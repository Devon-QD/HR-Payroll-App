/**
 * Money safety: extra payments pay only what was added, corrections never
 * repeat each other, a deleted posted run puts back what it changed, and a
 * returned payment is paid again once, to the account on file.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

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
vi.mock("@/src/modules/auth/lib/organization-scope", async (original) => ({ ...(await original<object>()), getSessionOrganizationId: async () => session.organizationId, resolveActorOrganizationId: async () => session.organizationId, requireSessionOrganizationId: async () => session.organizationId }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", async (original) => ({ ...(await original<object>()), requireActor: async () => ({ ok: true, actor: { userId: session.userId, can: () => true, canAny: () => true } }) }));
vi.mock("@/src/modules/payroll/services/notify-payroll-events", async (original) => ({ ...(await original<object>()), notifyPayRunReadyForReview: async () => undefined }));

const url = process.env.HR_TEST_DATABASE_URL;
const OCT = { from: day("2026-10-01"), to: day("2026-10-31") };

describe.skipIf(!url)("Money safety (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let posting: typeof import("./post-pay-run");
  let recalc: typeof import("./recalculate-draft-pay-run");
  let returns: typeof import("./payment-returns");
  let runs: typeof import("@/src/modules/payroll/actions/manage-pay-run");
  let org: Awaited<ReturnType<typeof makeDbOrg>>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
    prisma = (await import("@/lib/prisma")).prisma;
    posting = await import("./post-pay-run");
    recalc = await import("./recalculate-draft-pay-run");
    returns = await import("./payment-returns");
    runs = await import("@/src/modules/payroll/actions/manage-pay-run");
  }, 60_000);

  /** Two Accounts Officers on 8,000 a month who pay everything; the others are exempt. */
  beforeEach(async () => {
    org = await makeDbOrg(prisma);
    const { organizationId } = org;
    session.organizationId = organizationId;
    session.userId = org.user.fin;
    for (const id of Object.values(org.employee)) {
      const exempt = id !== org.employee.ao1 && id !== org.employee.ao2;
      await prisma.payrollProfile.create({ data: { employeeId: id, payFrequency: "MONTHLY", paymentMethod: "CASH", exemptFromNis: exempt, exemptFromPaye: exempt, exemptFromHealthSurcharge: exempt } });
    }
    await prisma.numberingSequence.create({ data: { organizationId, sequenceCode: "PAY_RUN", name: "Pay run", prefix: `PR${org.code}-` } });
    const from = day("2026-01-01");
    await prisma.payeTaxConfig.create({ data: { organizationId, taxYear: 2026, personalAllowanceAnnual: 90000, nisDeductiblePortion: 0.7, approvedDeductionCapAnnual: 60000, effectiveFrom: from, brackets: { create: [{ sortOrder: 1, upToAmount: 1000000, ratePercent: 25 }, { sortOrder: 2, ratePercent: 30 }] } } });
    await prisma.healthSurchargeConfig.create({ data: { organizationId, higherWeeklyAmount: 8.25, lowerWeeklyAmount: 4.8, weeklyEarningsThreshold: 109, monthlyEarningsThreshold: 469.99, effectiveFrom: from } });
    for (const [classCode, monthlyMin, monthlyMax, employeeWeeklyAmount] of [["I", 0, 9999.99, 90], ["II", 10000, null, 180]] as const) {
      await prisma.nisEarningsClass.create({ data: { organizationId, classCode, monthlyMin, monthlyMax, employeeWeeklyAmount, employerWeeklyAmount: employeeWeeklyAmount * 2, effectiveFrom: from } });
    }
    for (const who of ["ao1", "ao2"] as const) {
      await prisma.employee.update({ where: { id: org.employee[who] }, data: { nisNumber: "1", birNumber: "1", dateOfBirth: day("1990-01-01") } });
      await prisma.employmentContract.update({ where: { id: org.contract[who] }, data: { baseSalary: 8000 } });
    }
  });

  // Rates are read country-wide, so one test's must not reach the next.
  afterEach(async () => {
    const mine = { where: { organizationId: org.organizationId } };
    await prisma.payeTaxConfig.deleteMany(mine);
    await prisma.healthSurchargeConfig.deleteMany(mine);
    await prisma.nisEarningsClass.deleteMany(mine);
  });

  type Who = "ao1" | "ao2";
  const idle = { status: "idle", message: "" } as const;
  const load = (id: string) => prisma.payRun.findUniqueOrThrow({ where: { id }, include: { payrollPeriod: true, payslips: { include: { lineItems: true } } } });
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  };
  const newRunId = () => session.redirected.split("?")[0]!.split("/").at(-1)!;
  async function regular() {
    const result = await untilRedirect(runs.createMonthlyPayPeriod(idle, form({ periodKey: "2026-10", payeeGroup: "EMPLOYEE" })));
    expect(result, JSON.stringify(result)).toBeUndefined();
    return newRunId();
  }
  const supplemental = (sourcePayRunId: string, runKind: "CORRECTION" | "OFF_CYCLE", who: Who) =>
    untilRedirect(runs.createSupplementalPayRun(idle, form({ sourcePayRunId, runKind, employeeIds: org.employee[who] })));
  async function extra(sourcePayRunId: string, runKind: "CORRECTION" | "OFF_CYCLE", who: Who) {
    const result = await supplemental(sourcePayRunId, runKind, who);
    expect(result, JSON.stringify(result)).toBeUndefined();
    return newRunId();
  }
  async function addLine(payRunId: string, who: Who, fields: Record<string, string>) {
    const slip = (await load(payRunId)).payslips.find((row) => row.employeeId === org.employee[who])!;
    const result = await runs.addPayrollLineItem(idle, form({ payRunId, payslipId: slip.id, lineType: "EARNING", code: "BONUS", ...fields }));
    expect(result.status, result.message).toBe("success");
  }
  const work = async (payRunId: string, reason: "manual" | "approval") => recalc.recalculateDraftPayRunCore({ payRun: await load(payRunId), actorUserId: org.user.fin, metadata: {} as never, reason, clearApproval: false });
  async function post(id: string) {
    await prisma.payRun.update({ where: { id }, data: { status: "APPROVED", approvedById: org.user.gm, approvedAt: new Date() } });
    const payRun = await load(id);
    await prisma.$transaction((tx) => posting.postPayRunInTransaction(tx, { payRun, actorUserId: org.user.fin, postedAt: new Date(), metadata: {} as never }));
  }
  const slipOf = async (id: string, who: Who) => (await load(id)).payslips.find((row) => row.employeeId === org.employee[who])!;
  /** Gross, PAYE, NIS, Health Surcharge and net over every posted payslip. */
  async function posted(who: Who) {
    const slips = await prisma.payslip.findMany({ where: { employeeId: org.employee[who], status: "POSTED" } });
    return slips
      .map((slip) => {
        const lines = (slip.snapshot as unknown as { payslip: { deductions: { code: string; amount: number }[] } }).payslip.deductions;
        const of = (code: string) => lines.filter((line) => line.code === code).reduce((sum, line) => sum + line.amount, 0);
        return [Number(slip.grossPay), of("PAYE"), of("NIS_EMPLOYEE"), of("HEALTH_SURCHARGE"), Number(slip.netPay)];
      })
      .reduce((sum, row) => sum.map((value, index) => Math.round((value + row[index]!) * 100) / 100), [0, 0, 0, 0, 0]);
  }
  async function loan(who: Who, remaining: number, amount = 100) {
    const definition = await prisma.payrollComponentDefinition.create({ data: { organizationId: org.organizationId, code: `LOAN-${who}`, name: "Loan", kind: "DEDUCTION", category: "LOAN" } });
    const item = await prisma.employeePayrollRecurringItem.create({ data: { organizationId: org.organizationId, employeeId: org.employee[who], definitionId: definition.id, amount, remainingBalance: remaining, startDate: day("2026-01-01") } });
    return async () => {
      const row = await prisma.employeePayrollRecurringItem.findUniqueOrThrow({ where: { id: item.id } });
      return { left: Number(row.remainingBalance), on: row.isActive };
    };
  }

  it("pays only the added line on an off-cycle run, with the same tax as if it was on the month's pay", async () => {
    const balance = await loan("ao2", 500);
    const id = await regular();
    await addLine(id, "ao1", { label: "Bonus", amount: "3000", isTaxable: "on" });
    await post(id);
    expect(await balance()).toEqual({ left: 400, on: true });

    const off = await extra(id, "OFF_CYCLE", "ao2");
    expect(Number((await slipOf(off, "ao2")).netPay)).toBe(0);
    expect(await work(off, "manual")).toMatchObject({ ok: true });
    const empty = await work(off, "approval");
    expect(empty).toMatchObject({ ok: false });
    expect(JSON.stringify(empty)).toContain("nothing was added");

    await addLine(off, "ao2", { label: "Bonus", amount: "3000", isTaxable: "on" });
    expect(await work(off, "approval")).toMatchObject({ ok: true });
    const slip = await slipOf(off, "ao2");
    expect([Number(slip.grossPay), Number(slip.baseSalary)]).toEqual([3000, 0]);
    expect(Number(slip.netPay)).toBeLessThan(3000);
    await post(off);

    expect(await balance()).toEqual({ left: 400, on: true });
    const [withLoan, without] = [await posted("ao2"), await posted("ao1")];
    expect(withLoan.slice(0, 4)).toEqual(without.slice(0, 4));
    expect(withLoan[4]).toBe(without[4]! - 100);
  });

  it("pays the whole month on an off-cycle run to somebody the month missed", async () => {
    const id = await regular();
    await prisma.payslip.update({ where: { id: (await slipOf(id, "ao2")).id }, data: { status: "EXCLUDED" } });
    await post(id);
    await post(await extra(id, "OFF_CYCLE", "ao2"));
    expect(await posted("ao2")).toEqual(await posted("ao1"));
  });

  it("corrects a month once, keeps its one-off lines and leaves loans alone", async () => {
    const balance = await loan("ao1", 100);
    const id = await regular();
    await addLine(id, "ao1", { label: "Bonus", amount: "500", isTaxable: "on" });
    await post(id);
    expect(await balance()).toEqual({ left: 0, on: false });

    // Nothing changed: nothing to correct, although the loan is now paid off.
    const nothing = await extra(id, "CORRECTION", "ao1");
    expect((await slipOf(nothing, "ao1")).lineItems).toEqual([]);
    await untilRedirect(runs.deleteDraftPayRun(idle, form({ payRunId: nothing })));

    await prisma.employmentContract.update({ where: { id: org.contract.ao1 }, data: { baseSalary: 9000 } });
    const first = await extra(id, "CORRECTION", "ao1");
    expect(Number((await slipOf(first, "ao1")).grossPay)).toBe(1000);
    await post(first);

    const again = await extra(id, "CORRECTION", "ao1");
    expect((await slipOf(again, "ao1")).lineItems).toEqual([]);
    expect(await supplemental(first, "CORRECTION", "ao1")).toMatchObject({ status: "error", message: expect.stringContaining("is itself a correction") });

    // Back pay for the month already goes on another payslip: never both.
    await prisma.backPayDecision.create({ data: { organizationId: org.organizationId, employeeId: org.employee.ao1, payrollPeriodId: (await load(id)).payrollPeriodId, outcome: "NEXT_PAYSLIP", amount: 100, note: "Rise" } });
    expect(await supplemental(id, "CORRECTION", "ao1")).toMatchObject({ status: "error", message: expect.stringContaining("would pay it twice") });
  });

  it("reports a corrected month exactly as if it was paid right the first time", async () => {
    const { getNisMonthlyReturn } = await import("@/src/modules/payroll/data/get-nis-monthly-return");
    const { getTd4AnnualReturn } = await import("@/src/modules/payroll/data/get-td4-annual-return");
    const { extractStatutoryRemittanceRow, aggregateStatutoryRemittance } = await import("@/src/modules/payroll/lib/statutory-remittance");
    const salary = (who: Who, baseSalary: number) => prisma.employmentContract.update({ where: { id: org.contract[who] }, data: { baseSalary } });
    /** Everything filed or remitted for one person: NI 184, TD4, remittance, taxable pay. */
    async function filed(who: Who) {
      const employeeId = org.employee[who];
      const slips = await prisma.payslip.findMany({ where: { employeeId, status: "POSTED" } });
      const line = (await getNisMonthlyReturn("2026-10")).groups.flatMap((group) => group.lines).find((row) => row.employeeId === employeeId)!;
      const td4 = (await getTd4AnnualReturn(2026)).records.find((row) => row.employeeId === employeeId)!;
      return {
        remitted: aggregateStatutoryRemittance(slips.map((slip) => extractStatutoryRemittanceRow(slip.snapshot, "TTD")))[0],
        taxable: slips.reduce((sum, slip) => sum + Math.round(Number(slip.monthlyTaxableEarnings) * 100), 0) / 100,
        ni184: [line.salaryForPeriod, line.weeks, line.weeklyContribution, line.employeeShare, line.employerShare],
        td4: [td4.grossEarnings, td4.incomeTax, td4.nisDeducted, td4.healthSurchargeAmount],
      };
    }
    await salary("ao2", 12000);
    const id = await regular();
    await post(id);
    const [before, right] = [await filed("ao1"), await filed("ao2")];
    expect(right.ni184[4]).toBe(before.ni184[4]! * 2);

    await salary("ao1", 12000);
    const raise = await extra(id, "CORRECTION", "ao1");
    expect(await work(raise, "manual")).toMatchObject({ ok: true });
    await post(raise);
    expect(await filed("ao1")).toEqual(right);

    // Put back: the second correction takes money, NIS and tax off again.
    await salary("ao1", 8000);
    const back = await extra(id, "CORRECTION", "ao1");
    expect(Number((await slipOf(back, "ao1")).monthlyTaxableEarnings)).toBeLessThan(0);
    await post(back);
    expect(await filed("ao1")).toEqual(before);

    // A line typed on a correction is paid once and is no part of the next difference.
    const typed = await extra(id, "CORRECTION", "ao1");
    await addLine(typed, "ao1", { label: "Agreed extra", amount: "250", isTaxable: "on" });
    expect(Number((await slipOf(typed, "ao1")).monthlyTaxableEarnings)).toBe(250);
    await post(typed);
    const after = await extra(id, "CORRECTION", "ao1");
    expect(Number((await slipOf(after, "ao1")).monthlyTaxableEarnings)).toBe(0);
  });

  it("puts back what a deleted posted run changed, once its number is typed", async () => {
    const balance = await loan("ao1", 100);
    const id = await regular();
    const category = await prisma.expenseCategory.create({ data: { organizationId: org.organizationId, name: "Travel" } });
    const claim = await prisma.expenseClaim.create({ data: { organizationId: org.organizationId, claimNumber: `EX-${org.code}`, employeeId: org.employee.ao1, categoryId: category.id, amount: 50, incurredOn: OCT.from, description: "Taxi", status: "IN_PAY_RUN", payRunId: id, createdByUserId: org.user.ao1 } });
    await post(id);
    expect(await balance()).toEqual({ left: 0, on: false });
    const { runNumber } = await load(id);

    expect(await runs.deleteDraftPayRun(idle, form({ payRunId: id }))).toMatchObject({ status: "error", message: `Type ${runNumber} to confirm.` });
    const off = await extra(id, "OFF_CYCLE", "ao1");
    expect(await runs.deleteDraftPayRun(idle, form({ payRunId: id, confirmRunNumber: runNumber }))).toMatchObject({ status: "error", message: expect.stringContaining("Delete that first") });
    expect(await balance()).toEqual({ left: 0, on: false });

    await untilRedirect(runs.deleteDraftPayRun(idle, form({ payRunId: off })));
    const gone = await untilRedirect(runs.deleteDraftPayRun(idle, form({ payRunId: id, confirmRunNumber: runNumber })));
    expect(gone, JSON.stringify(gone)).toBeUndefined();
    expect(await prisma.payRun.count({ where: { id } })).toBe(0);
    expect(await balance()).toEqual({ left: 100, on: true });
    expect(await prisma.expenseClaim.findUniqueOrThrow({ where: { id: claim.id } })).toMatchObject({ status: "APPROVED", payRunId: null, paidAt: null });

    // The month can be paid again, and takes the loan again.
    await post(await regular());
    expect(await balance()).toEqual({ left: 0, on: false });
  });

  it("puts loans back for runs posted before the amounts were kept", async () => {
    const balance = await loan("ao1", 250);
    const id = await regular();
    await post(id);
    await prisma.$executeRaw`UPDATE audit.audit_events SET "newValues" = "newValues" - 'recurringTaken' WHERE "entityId" = ${id}`;
    await untilRedirect(runs.deleteDraftPayRun(idle, form({ payRunId: id, confirmRunNumber: (await load(id)).runNumber })));
    expect(await balance()).toEqual({ left: 250, on: true });
  });

  it("pays a returned payment again once, to the account on file now", async () => {
    const id = await regular();
    await post(id);
    const slip = await slipOf(id, "ao1");
    const account = (number: string, more: object) => ({ organizationId: org.organizationId, employeeId: org.employee.ao1, bankName: "Test Bank", accountNumber: number, accountNumberLastFour: number.slice(-4), isVerified: true, effectiveFrom: day("2026-01-01"), ...more });
    const old = await prisma.employeeBankAccount.create({ data: account("11110000", { isActive: false, archivedAt: new Date() }) });
    const payment = await prisma.payrollPayment.create({ data: { organizationId: org.organizationId, payRunId: id, payslipId: slip.id, employeeId: org.employee.ao1, netPay: 700, allocatedAmount: 700, unallocatedAmount: 0, paymentMethod: "BANK_TRANSFER" } });
    const { id: allocationId } = await prisma.payrollPaymentAllocation.create({ data: { payrollPaymentId: payment.id, employeeBankAccountId: old.id, bankName: "Test Bank", accountNumberMasked: "••••0000", amount: 700, sequence: 1, allocationKind: "REMAINDER", status: "RETURNED", returnedAmount: 700 } });
    const again = () => returns.regenerateFailedPaymentAllocation({ allocationId, actorUserId: org.user.fin });

    expect(await again()).toMatchObject({ ok: false });
    await prisma.employeeBankAccount.create({ data: account("22229999", { isPrimary: true, supersedesAccountId: old.id }) });
    const results = await Promise.all([again(), again(), again()]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await again()).toMatchObject({ ok: false, error: expect.stringContaining("already dealt with") });
    const made = await prisma.payrollPaymentAllocation.findMany({ where: { payrollPaymentId: payment.id, status: "READY" } });
    expect(made.map((row) => [row.accountNumberMasked, Number(row.amount), row.sequence])).toEqual([["••••9999", 700, 2]]);
  });
});
