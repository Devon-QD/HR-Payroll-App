/**
 * A salary nobody knows yet, one that comes late, and one changed from a past
 * day: never paid as zero, never paid twice, posted months never rewritten.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";
import { PAY_RULES_DEFAULT, PAY_RULES_SETTING_CODE } from "@/src/modules/payroll/lib/pay-rules";

const session = vi.hoisted(() => ({ organizationId: "", userId: "", redirected: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
// The real redirect throws: an action must stop there, as it does in the app.
vi.mock("next/navigation", async (original) => {
  const real = await original<typeof import("next/navigation")>();
  return { ...real, redirect: (to: string) => { session.redirected = to; return real.redirect(to); } };
});
const untilRedirect = <T,>(run: Promise<T>) => run.catch((error: { digest?: string }) => { if (error.digest?.startsWith("NEXT_REDIRECT")) return undefined; throw error; });
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/lib/organization-scope", async (original) => ({ ...(await original<object>()), getSessionOrganizationId: async () => session.organizationId, requireSessionOrganizationId: async () => session.organizationId }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", async (original) => ({ ...(await original<object>()), requireActor: async () => ({ ok: true, actor: { userId: session.userId, can: () => true, canAny: () => true } }) }));
vi.mock("@/src/modules/payroll/services/notify-payroll-events", async (original) => ({ ...(await original<object>()), notifyPayRunReadyForReview: async () => undefined }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Unknown and back-dated salary (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let salary: typeof import("./contract-salary");
  let back: typeof import("./back-pay");
  let posting: typeof import("./post-pay-run");
  let adding: typeof import("./add-to-draft-run");
  let recalc: typeof import("./recalculate-draft-pay-run");
  let find: typeof import("@/src/modules/payroll/data/get-back-pay");
  let leftOut: typeof import("@/src/modules/payroll/data/get-left-out-people");
  let preview: typeof import("@/src/modules/payroll/lib/build-pay-run-snapshots");
  let readiness: typeof import("@/src/modules/payroll/data/get-payroll-readiness");
  let runs: typeof import("@/src/modules/payroll/actions/manage-pay-run");
  let facts: typeof import("@/src/modules/payroll/data/payroll-lifecycle-facts");
  let org: Awaited<ReturnType<typeof makeDbOrg>>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    salary = await import("./contract-salary");
    back = await import("./back-pay");
    posting = await import("./post-pay-run");
    adding = await import("./add-to-draft-run");
    recalc = await import("./recalculate-draft-pay-run");
    find = await import("@/src/modules/payroll/data/get-back-pay");
    leftOut = await import("@/src/modules/payroll/data/get-left-out-people");
    preview = await import("@/src/modules/payroll/lib/build-pay-run-snapshots");
    readiness = await import("@/src/modules/payroll/data/get-payroll-readiness");
    runs = await import("@/src/modules/payroll/actions/manage-pay-run");
    facts = await import("@/src/modules/payroll/data/payroll-lifecycle-facts");
  }, 60_000);

  /** Six people on 1,000 a month, ready to be paid in cash. ao1's salary is not known. */
  beforeEach(async () => {
    org = await makeDbOrg(prisma);
    session.organizationId = org.organizationId;
    session.userId = org.user.fin;
    for (const id of Object.values(org.employee)) {
      await prisma.payrollProfile.create({ data: { employeeId: id, payFrequency: "MONTHLY", paymentMethod: "CASH", exemptFromNis: true, exemptFromPaye: true, exemptFromHealthSurcharge: true } });
    }
    await prisma.numberingSequence.create({ data: { organizationId: org.organizationId, sequenceCode: "PAY_RUN", name: "Pay run", prefix: `PR${org.code}-` } });
    await prisma.employmentContract.update({ where: { id: org.contract.ao1 }, data: { baseSalary: null } });
    // Back pay on a run of its own for the month (since v0.162.0 the default is the next payslip).
    const versions = PAY_RULES_DEFAULT.map((version) => ({ ...version, backPay: "FOR_MONTH" }));
    await prisma.domainSetting.create({ data: { organizationId: org.organizationId, settingCode: PAY_RULES_SETTING_CODE, name: "Pay rules", moduleKey: "payroll", dataType: "JSON", value: { versions } as never } });
  });

  // Rates are read country-wide, so one test's must not reach the next.
  afterEach(async () => {
    const mine = { where: { organizationId: org.organizationId } };
    await prisma.payeTaxConfig.deleteMany(mine);
    await prisma.healthSurchargeConfig.deleteMany(mine);
    await prisma.nisEarningsClass.deleteMany(mine);
  });

  const actor = (who: "fin" | "ao1" = "fin") => ({ userId: org.user[who], organizationId: org.organizationId, defaultCurrency: "TTD", audit: {} as never });
  const months = { sep: ["2026-09-01", "2026-09-30"], oct: ["2026-10-01", "2026-10-31"], nov: ["2026-11-01", "2026-11-30"] } as const;
  /** Creates the regular run through the same action the page uses. */
  async function regular(month: keyof typeof months) {
    const form = new FormData();
    form.set("periodKey", months[month][0].slice(0, 7));
    form.set("payeeGroup", "EMPLOYEE");
    session.redirected = "";
    const result = await untilRedirect(runs.createMonthlyPayPeriod({ status: "idle", message: "" }, form));
    expect(result, JSON.stringify(result)).toBeUndefined();
    return session.redirected.split("/").at(-1)!;
  }
  const load = (id: string) => prisma.payRun.findUniqueOrThrow({ where: { id }, include: { payrollPeriod: true, payslips: { include: { lineItems: true } } } });
  /** The run and its payslips; posting another run closes the month again. */
  const frozen = async (id: string) => ({ ...(await load(id)), payrollPeriod: null });
  async function post(id: string) {
    await prisma.payRun.update({ where: { id }, data: { status: "APPROVED", approvedById: org.user.gm, approvedAt: new Date() } });
    const payRun = await load(id);
    await prisma.$transaction((tx) => posting.postPayRunInTransaction(tx, { payRun, actorUserId: org.user.fin, postedAt: new Date(), metadata: {} as never }));
  }
  const enter = (amount: number, from: string, who: "ao1" | "ao2" = "ao1", by: "fin" | "ao1" = "fin") =>
    salary.setContractSalary(actor(by), { employeeId: org.employee[who], contractId: org.contract[who], salary: amount, from, approvedOn: null, reference: null });
  const owed = (who: "ao1" | "ao2" = "ao1") => find.findBackPay(prisma, org.organizationId, [org.employee[who]]);

  it("leaves an unknown salary out of the run by name, never at zero, and pays everybody else", async () => {
    const run = await load(await regular("oct"));
    expect(run.payslips.map((slip) => slip.employeeId)).not.toContain(org.employee.ao1);
    expect(run.payslips).toHaveLength(5);
    expect(Number(run.totalNet)).toBe(5000);
    const [person, ...rest] = await leftOut.findLeftOutPeople({ organizationId: org.organizationId, payeeGroup: "EMPLOYEE", periodStart: run.payrollPeriod.periodStart, periodEnd: run.payrollPeriod.periodEnd, onRun: run.payslips.map((slip) => slip.employeeId) });
    expect(rest).toEqual([]);
    expect(person).toMatchObject({ employeeId: org.employee.ao1, ready: false, reason: "Salary not known yet." });
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { entityType: "PayRun", entityId: run.id } });
    expect(audit.description).toContain("not on it: Ana One");
    const slip = await preview.buildEmployeePayRunSnapshot(org.employee.ao1, day("2026-10-31"), { periodStart: day("2026-10-01"), periodEnd: day("2026-10-31") });
    expect(slip?.isReady).toBe(false);
    expect(slip?.snapshot.payslip.earnings).toEqual([]);
  });

  it("does not let an unknown salary block leave", async () => {
    expect((await org.leave("ao1")).status).toBe("PENDING_APPROVAL");
  });

  it("pays a missed month once the salary arrives, without touching the posted run", async () => {
    const id = await regular("oct");
    await post(id);
    const before = await frozen(id);
    expect((await owed())[0]!.verdict).toMatchObject({ state: "HELD" });
    expect((await find.listPayrollToSettle(org.organizationId)).map((item) => item.what)).toEqual(["SALARY"]);

    expect(await enter(3100, "2026-01-01")).toMatchObject({ ok: true });
    const [month] = await owed();
    expect(month!.verdict).toMatchObject({ state: "OWED", kind: "MISSED" });
    expect(await back.workOutBackPay(month!)).toEqual({ ok: true, gross: 3100, net: 3100 });
    expect((await find.listPayrollToSettle(org.organizationId)).map((item) => item.what)).toEqual(["BACK_PAY"]);

    const made = await back.prepareBackPay(actor(), { employeeId: org.employee.ao1, periodId: month!.periodId });
    expect(made, made.message).toMatchObject({ ok: true });
    const draft = await load(made.payRunId!);
    expect(draft).toMatchObject({ status: "DRAFT", runKind: "OFF_CYCLE", sourcePayRunId: id, employeeCount: 1 });
    expect(Number(draft.totalNet)).toBe(3100);
    expect((await owed())[0]!.verdict.state).toBe("IN_RUN");
    expect(await frozen(id)).toEqual(before);

    await post(made.payRunId!);
    expect(await owed()).toEqual([]);
    expect(await find.listPayrollToSettle(org.organizationId)).toEqual([]);
  });

  it("pays only the difference when a salary changes from a past day", async () => {
    const id = await regular("oct");
    await post(id);
    const before = await frozen(id);
    expect(await enter(1310, "2026-10-16", "ao2")).toMatchObject({ ok: true });
    const contract = await prisma.employmentContract.findUniqueOrThrow({ where: { id: org.contract.ao2 }, include: { salarySteps: { orderBy: { effectiveFrom: "asc" } } } });
    expect(Number(contract.baseSalary)).toBe(1310);
    expect(contract.salarySteps.map((step) => [step.kind, Number(step.baseSalary)])).toEqual([["CARRIED", 1000], ["CHANGED", 1310]]);

    const [month] = await owed("ao2");
    expect(month!.verdict).toMatchObject({ state: "OWED", kind: "SHORT" });
    // 310 more a month, for 16 of 31 days.
    expect(await back.workOutBackPay(month!)).toEqual({ ok: true, gross: 160, net: 160 });
    const made = await back.prepareBackPay(actor(), { employeeId: org.employee.ao2, periodId: month!.periodId });
    const draft = await load(made.payRunId!);
    expect(draft.runKind).toBe("CORRECTION");
    expect(Number(draft.totalNet)).toBe(160);
    const again = await recalc.recalculateDraftPayRunCore({ payRun: draft, actorUserId: org.user.fin, metadata: {} as never });
    expect(again).toMatchObject({ ok: true, totalNet: 160, figuresChanged: false });
    await post(made.payRunId!);
    expect((await owed("ao2"))[0]!.verdict.state).toBe("PAID");
    expect(await frozen(id)).toEqual(before);
    // The next month is simply paid at the new salary.
    const november = await load(await regular("nov"));
    expect(Number(november.payslips.find((slip) => slip.employeeId === org.employee.ao2)!.netPay)).toBe(1310);
  });

  it("takes the same tax and contributions as a payslip that was right first time", async () => {
    const organizationId = org.organizationId;
    const from = day("2026-01-01");
    await prisma.payeTaxConfig.create({ data: { organizationId, taxYear: 2026, personalAllowanceAnnual: 90000, nisDeductiblePortion: 0.7, approvedDeductionCapAnnual: 60000, effectiveFrom: from, brackets: { create: [{ sortOrder: 1, upToAmount: 1000000, ratePercent: 25 }, { sortOrder: 2, ratePercent: 30 }] } } });
    await prisma.healthSurchargeConfig.create({ data: { organizationId, higherWeeklyAmount: 8.25, lowerWeeklyAmount: 4.8, weeklyEarningsThreshold: 109, monthlyEarningsThreshold: 469.99, effectiveFrom: from } });
    for (const [classCode, monthlyMin, monthlyMax, employeeWeeklyAmount] of [["I", 0, 9999.99, 90], ["II", 10000, null, 180]] as const) {
      await prisma.nisEarningsClass.create({ data: { organizationId, classCode, monthlyMin, monthlyMax, employeeWeeklyAmount, employerWeeklyAmount: employeeWeeklyAmount * 2, effectiveFrom: from } });
    }
    for (const who of ["ao1", "ao2"] as const) {
      await prisma.employee.update({ where: { id: org.employee[who] }, data: { nisNumber: "1", birNumber: "1", dateOfBirth: day("1990-01-01") } });
      await prisma.payrollProfile.update({ where: { employeeId: org.employee[who] }, data: { exemptFromNis: false, exemptFromPaye: false, exemptFromHealthSurcharge: false } });
    }
    await prisma.employmentContract.update({ where: { id: org.contract.ao2 }, data: { baseSalary: 8000 } });
    const id = await regular("oct");
    await post(id);
    await enter(12000, "2026-01-01");
    await enter(12000, "2026-10-01", "ao2");

    const parts = (slip: { grossPay: unknown; netPay: unknown; payeAmount: unknown; nisEmployeeAmount: unknown; healthSurchargeAmount: unknown }) =>
      [slip.grossPay, slip.payeAmount, slip.nisEmployeeAmount, slip.healthSurchargeAmount, slip.netPay].map(Number);
    const paid: Record<string, number[]> = {};
    for (const who of ["ao1", "ao2"] as const) {
      const [month] = await owed(who);
      const made = await back.prepareBackPay(actor(), { employeeId: org.employee[who], periodId: month!.periodId });
      expect(made, made.message).toMatchObject({ ok: true });
      await post(made.payRunId!);
      const slips = await prisma.payslip.findMany({ where: { employeeId: org.employee[who], status: "POSTED" } });
      paid[who] = slips.map(parts).reduce((sum, row) => sum.map((value, index) => Math.round((value + row[index]!) * 100) / 100), [0, 0, 0, 0, 0]);
    }
    // One was missing from the run, the other was paid 8,000: both end up the same.
    expect(paid.ao2).toEqual(paid.ao1);
    const [gross, paye, nis, health, net] = paid.ao1!;
    expect(gross).toBe(12000);
    for (const taken of [paye, nis, health]) expect(taken).toBeGreaterThan(0);
    expect(net).toBeCloseTo(gross! - paye! - nis! - health!, 2);
  });

  it("never takes money back by itself when a salary goes down", async () => {
    await post(await regular("oct"));
    await enter(900, "2026-10-01", "ao2");
    const [month] = await owed("ao2");
    expect(await back.workOutBackPay(month!)).toEqual({ ok: true, gross: -100, net: -100 });
    expect(await back.prepareBackPay(actor(), { employeeId: org.employee.ao2, periodId: month!.periodId })).toMatchObject({ ok: false });
  });

  it("makes one run when two people prepare the same month at once", async () => {
    await post(await regular("oct"));
    await enter(3100, "2026-01-01");
    const [month] = await owed();
    const input = { employeeId: org.employee.ao1, periodId: month!.periodId };
    const results = await Promise.all([1, 2, 3].map(() => back.prepareBackPay(actor(), input)));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await prisma.payRun.count({ where: { organizationId: org.organizationId, runKind: "OFF_CYCLE" } })).toBe(1);
  });

  it("lowers a loan once for a month paid late, and not again for a correction", async () => {
    const definition = await prisma.payrollComponentDefinition.create({ data: { organizationId: org.organizationId, code: "LOAN", name: "Loan", kind: "DEDUCTION", category: "LOAN" } });
    const item = await prisma.employeePayrollRecurringItem.create({ data: { organizationId: org.organizationId, employeeId: org.employee.ao1, definitionId: definition.id, amount: 100, remainingBalance: 500, startDate: day("2026-01-01") } });
    const balance = async () => Number((await prisma.employeePayrollRecurringItem.findUniqueOrThrow({ where: { id: item.id } })).remainingBalance);
    await post(await regular("oct"));
    expect(await balance()).toBe(500);
    await enter(3100, "2026-01-01");
    const [month] = await owed();
    const input = { employeeId: org.employee.ao1, periodId: month!.periodId };
    const made = await back.prepareBackPay(actor(), input);
    expect(Number((await load(made.payRunId!)).totalNet)).toBe(3000);
    await post(made.payRunId!);
    expect(await balance()).toBe(400);
    await enter(3410, "2026-10-01");
    const correction = await back.prepareBackPay(actor(), input);
    expect(correction, correction.message).toMatchObject({ ok: true });
    expect(Number((await load(correction.payRunId!)).totalNet)).toBe(310);
    await post(correction.payRunId!);
    expect(await balance()).toBe(400);
  });

  it("records a month paid outside, and lets that be taken back", async () => {
    await post(await regular("oct"));
    await enter(3100, "2026-01-01");
    const [month] = await owed();
    const input = { employeeId: org.employee.ao1, periodId: month!.periodId, outcome: "PAID_OUTSIDE", amount: 3100, paidOn: "2026-11-05", note: "Cheque 114" };
    expect(await back.decideBackPay(actor(), { ...input, note: " " })).toMatchObject({ ok: false });
    expect(await back.decideBackPay(actor("ao1"), input)).toMatchObject({ ok: false });
    expect(await back.decideBackPay(actor(), input)).toMatchObject({ ok: true });
    const [settled] = await owed();
    expect(settled).toMatchObject({ verdict: { state: "DECIDED" }, decision: { amount: 3100, by: "Femi Noel" } });
    expect(await back.prepareBackPay(actor(), input)).toMatchObject({ ok: false });
    expect(await back.withdrawBackPayDecision(actor(), settled!.decision!.id)).toMatchObject({ ok: true });
    expect((await owed())[0]!.verdict.state).toBe("OWED");
  });

  it("refuses your own salary and another organisation's people", async () => {
    expect(await enter(9000, "2026-01-01", "ao1", "ao1")).toMatchObject({ ok: false });
    const other = await makeDbOrg(prisma);
    const foreign = { employeeId: other.employee.ao2, contractId: other.contract.ao2, salary: 9000, from: "2026-02-01", approvedOn: null, reference: null };
    expect(await salary.setContractSalary(actor(), foreign)).toMatchObject({ ok: false });
    expect(await salary.setPayrollStanding(actor(), { employeeId: other.employee.ao2, paidHere: false, note: "x" })).toMatchObject({ ok: false });
    expect(Number((await prisma.employmentContract.findUniqueOrThrow({ where: { id: other.contract.ao2 } })).baseSalary)).toBe(1000);
    expect(await prisma.contractSalaryStep.count({ where: { organizationId: other.organizationId } })).toBe(0);
  });

  it("lets HR fill in an unknown salary, but not wipe a known one or overwrite dated ones", async () => {
    session.userId = org.user.adm;
    await prisma.employmentModel.create({ data: { organizationId: org.organizationId, code: "PERMANENT", name: "Permanent", hasEndDate: false, legacyContractType: "PERMANENT" } });
    await prisma.numberingSequence.create({ data: { organizationId: org.organizationId, sequenceCode: "EMPLOYMENT_RECORD", prefix: "ER-", currentNumber: 0, minimumLength: 6 } });
    const { createEmploymentContract } = await import("@/src/modules/hr/actions/create-employment-contract");
    const save = async (who: "ao1" | "ao2", fields: Record<string, string>) => {
      const form = new FormData();
      const contract = await prisma.employmentContract.findUniqueOrThrow({ where: { id: org.contract[who] } });
      for (const [key, value] of Object.entries({ employeeId: org.employee[who], sourceContractId: contract.id, contractNumber: contract.contractNumber ?? `C-${org.code}-${who}`, employmentModelCode: "PERMANENT", contractType: "PERMANENT", changeType: "INITIAL", formMode: "edit", startDate: "2026-01-01", jobTitle: "Accounts Officer", positionId: org.seat[who], currency: "TTD", allowances: "[]", leaveYears: "[]", ...fields })) form.set(key, value);
      return untilRedirect(createEmploymentContract({ status: "idle", message: "" } as never, form));
    };
    const now = async (who: "ao1" | "ao2") => (await prisma.employmentContract.findUniqueOrThrow({ where: { id: org.contract[who] } })).baseSalary;
    expect(JSON.stringify(await save("ao1", { baseSalary: "" }))).toContain("Enter a valid salary.");
    expect(JSON.stringify(await save("ao2", { salaryUnknown: "on", baseSalary: "" }))).toContain("already has a salary");
    const filled = await save("ao1", { baseSalary: "3100" });
    expect(Number(await now("ao1")), JSON.stringify(filled)).toBe(3100);
    expect(await prisma.employmentContract.count({ where: { employeeId: org.employee.ao1 } })).toBe(1);
    expect(await prisma.contractSalaryStep.findMany({ where: { contractId: org.contract.ao1 }, select: { kind: true } })).toEqual([{ kind: "ENTERED" }]);
    expect(JSON.stringify(await save("ao1", { baseSalary: "9999" }))).toContain("dates set by Payroll");
    expect(Number(await now("ao1"))).toBe(3100);
    expect(Number(await now("ao2"))).toBe(1000);
  });

  it("adds somebody to a draft run once they are ready, and only once", async () => {
    const id = await regular("oct");
    const input = { payRunId: id, employeeId: org.employee.ao1 };
    expect(await adding.addToDraftRun(actor(), input)).toMatchObject({ ok: false });
    await enter(3100, "2026-01-01");
    const results = await Promise.all([adding.addToDraftRun(actor(), input), adding.addToDraftRun(actor(), input)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const run = await load(id);
    expect([run.employeeCount, Number(run.totalNet)]).toEqual([6, 8100]);
    await post(id);
    expect(await adding.addToDraftRun(actor(), input)).toMatchObject({ ok: false });
    expect(await owed()).toEqual([]);
  });

  it("stops expecting somebody this payroll does not pay", async () => {
    const employeeId = org.employee.ao1;
    expect(await salary.setPayrollStanding(actor(), { employeeId, paidHere: false, note: "" })).toMatchObject({ ok: false });
    expect(await salary.setPayrollStanding(actor(), { employeeId, paidHere: false, note: "Paid by head office" })).toMatchObject({ ok: true });
    expect((await readiness.getPayrollReadiness({ taxYearAsOf: false, includeFileCompleteness: false })).rows.map((row) => row.employeeId)).not.toContain(employeeId);
    expect((await facts.loadPayrollFacts({ employeeId })).map((fact) => fact.state)).toEqual(["NOT_APPLICABLE", "NOT_APPLICABLE"]);
    expect(await find.listPayrollToSettle(org.organizationId)).toEqual([]);
    const id = await regular("oct");
    expect(await salary.setPayrollStanding(actor(), { employeeId: org.employee.ao2, paidHere: false, note: "x" })).toMatchObject({ ok: false });
    await post(id);
    expect(await owed()).toEqual([]);
    await salary.setPayrollStanding(actor(), { employeeId, paidHere: true, note: "" });
    expect((await owed())[0]!.verdict.state).toBe("HELD");
  });
});
