/**
 * A month's pay from start to finish through the app's own actions: create,
 * calculate, approve and post, each by a signed-in person with their own
 * access. Only the browser's cookie and the page redirect are stood in for, so
 * permissions, two-step verification and the two-person rule are the real ones.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg, type Who } from "@/src/modules/governance/services/db-fixture";
import { PAY_RULES_DEFAULT, PAY_RULES_SETTING_CODE } from "@/src/modules/payroll/lib/pay-rules";
import { APPROVED_IT_REASON, BUSY_RECALCULATING_REASON } from "@/src/modules/payroll/lib/pay-run-moves";

const browser = vi.hoisted(() => ({ session: null as { sessionId: string; userId: string } | null, redirected: "", failAudit: "" }));
vi.mock("server-only", () => ({}));
// Follow-up notices run after the page has answered; here they stay queued.
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: () => undefined }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
// The real redirect throws: an action must stop there, as it does in the app.
vi.mock("next/navigation", async (original) => {
  const real = await original<typeof import("next/navigation")>();
  return { ...real, redirect: (to: string) => { browser.redirected = to; return real.redirect(to); } };
});
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/lib/session-cookie", async (original) => ({ ...(await original<object>()), readSessionToken: async () => browser.session }));

// The last write of posting can be made to fail, to prove nothing before it stays.
vi.mock("@/src/modules/audit/services/record-audit-event", async (original) => {
  const real = await original<typeof import("@/src/modules/audit/services/record-audit-event")>();
  return { ...real, recordAuditEvent: async (...args: Parameters<typeof real.recordAuditEvent>) => {
    if (browser.failAudit && args[1].description?.startsWith(browser.failAudit)) throw new Error("The database went away.");
    return real.recordAuditEvent(...args);
  } };
});

const url = process.env.HR_TEST_DATABASE_URL;
type Runs = typeof import("./manage-pay-run");
type Action = Runs["postPayRun"];

describe.skipIf(!url)("A pay run from start to finish (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let runs: Runs;
  let org: Awaited<ReturnType<typeof makeDbOrg>>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
    prisma = (await import("@/lib/prisma")).prisma;
    runs = await import("./manage-pay-run");
  }, 60_000);

  /**
   * Six people paid in cash. Ana earns 20,000 and Ben 8,000; both gave a
   * TD1 and pay PAYE, NIS and Health Surcharge; the other four earn 1,000 and are exempt.
   * Femi and Gita do payroll, Sam only prepares it, Alicia has no payroll access.
   */
  beforeEach(async () => {
    org = await makeDbOrg(prisma);
    const { organizationId, code } = org;
    for (const [who, id] of Object.entries(org.employee)) {
      const exempt = who !== "ao1" && who !== "ao2";
      await prisma.payrollProfile.create({ data: { employeeId: id, payFrequency: "MONTHLY", paymentMethod: "CASH", exemptFromNis: exempt, exemptFromPaye: exempt, exemptFromHealthSurcharge: exempt } });
    }
    for (const [who, baseSalary] of [["ao1", 20000], ["ao2", 8000]] as const) {
      await prisma.employee.update({ where: { id: org.employee[who] }, data: { nisNumber: "1", birNumber: "1", dateOfBirth: day("1990-01-01") } });
      await prisma.employmentContract.update({ where: { id: org.contract[who] }, data: { baseSalary } });
      await prisma.employeeTaxProfile.create({ data: { organizationId, employeeId: org.employee[who], taxYear: 2026, effectiveFrom: day("2026-01-01"), taxCalculationMethod: "STANDARD_NON_CUMULATIVE", td1TaxMode: "STANDARD_TD1", td1Submitted: true, td1DeclarationStatus: "SUBMITTED", personalAllowanceEligible: true, td1PersonalAllowanceClaimed: true, td1NisClaimed: true, previousEmploymentStatus: "NO_PREVIOUS_EMPLOYMENT", otherEmolumentIncomeStatus: "NO_OTHER_EMOLUMENTS" } });
    }
    await prisma.numberingSequence.create({ data: { organizationId, sequenceCode: "PAY_RUN", name: "Pay run", prefix: `PR${code}-` } });
    const from = day("2026-01-01");
    await prisma.payeTaxConfig.create({ data: { organizationId, taxYear: 2026, personalAllowanceAnnual: 90000, nisDeductiblePortion: 0.7, approvedDeductionCapAnnual: 60000, effectiveFrom: from, brackets: { create: [{ sortOrder: 1, upToAmount: 1000000, ratePercent: 25 }, { sortOrder: 2, ratePercent: 30 }] } } });
    await prisma.healthSurchargeConfig.create({ data: { organizationId, higherWeeklyAmount: 8.25, lowerWeeklyAmount: 4.8, weeklyEarningsThreshold: 109, monthlyEarningsThreshold: 469.99, effectiveFrom: from } });
    for (const [classCode, monthlyMin, monthlyMax, employeeWeeklyAmount] of [["I", 0, 9999.99, 90], ["II", 10000, null, 180]] as const) {
      await prisma.nisEarningsClass.create({ data: { organizationId, classCode, monthlyMin, monthlyMax, employeeWeeklyAmount, employerWeeklyAmount: employeeWeeklyAmount * 2, effectiveFrom: from } });
    }
    for (const [who, permissions] of [["fin", ["payroll.manage"]], ["gm", ["payroll.manage"]], ["sup", ["payroll.manage", "payroll.pay_runs.prepare"]]] as const) {
      const role = await prisma.role.create({ data: { code: `PAY_${who}_${code}`, name: `Payroll ${who} ${code}` } });
      for (const permissionCode of permissions) {
        const permission = await prisma.permission.upsert({ where: { code: permissionCode }, update: {}, create: { code: permissionCode, name: permissionCode, moduleKey: "payroll" } });
        await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id } });
      }
      await prisma.userRole.create({ data: { userId: org.user[who], roleId: role.id } });
    }
    for (const who of ["fin", "gm", "sup", "adm"] as const) {
      await prisma.userMfaFactor.create({ data: { userId: org.user[who], status: "ACTIVE", secretCiphertext: "made-up" } });
    }
  });

  // Rates and the job queue are shared country-wide, so one test's must not reach the next.
  afterEach(async () => {
    const mine = { where: { organizationId: org.organizationId } };
    await prisma.payEngineJob.deleteMany(mine);
    await prisma.payeTaxConfig.deleteMany(mine);
    await prisma.healthSurchargeConfig.deleteMany(mine);
    await prisma.nisEarningsClass.deleteMany(mine);
    browser.failAudit = "";
  });

  const idle = { status: "idle", message: "" } as const;
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  /** Signs somebody in on this browser; their code was entered this many minutes ago. */
  async function as(who: Who, codeMinutesAgo = 1) {
    const session = await prisma.userSession.create({ data: { userId: org.user[who], expiresAt: minutesAgo(-60), mfaVerifiedAt: minutesAgo(codeMinutesAgo) } });
    browser.session = { sessionId: session.id, userId: org.user[who] };
  }
  /** What the page gets back; undefined when the action finished and moved on to another page. */
  async function press(action: Action, fields: Record<string, string>) {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return (await action(idle, data).catch((error: { digest?: string }) => {
      if (error.digest?.startsWith("NEXT_REDIRECT")) return undefined;
      throw error;
    })) as Awaited<ReturnType<Action>> | undefined;
  }
  const refused = (result: Awaited<ReturnType<typeof press>>, message: string | RegExp) => {
    expect(result?.status, JSON.stringify(result)).toBe("error");
    expect(result!.message).toMatch(message);
  };
  const OCTOBER = { periodKey: "2026-10", payeeGroup: "EMPLOYEE" };
  /** Femi makes October's run. */
  async function create(who: Who = "fin") {
    await as(who);
    expect(await press(runs.createMonthlyPayPeriod, OCTOBER)).toBeUndefined();
    return browser.redirected.split("?")[0]!.split("/").at(-1)!;
  }
  async function works(who: Who, action: Action, fields: Record<string, string>) {
    await as(who);
    const result = await press(action, fields);
    expect(result?.status ?? "success", result?.message).toBe("success");
  }
  const calculate = (payRunId: string, who: Who = "fin") => works(who, runs.recalculateDraftPayRun, { payRunId });
  const approve = (payRunId: string, who: Who = "gm") => works(who, runs.approveDraftPayRun, { payRunId });
  const post = (payRunId: string, who: Who = "fin") => works(who, runs.postPayRun, { payRunId });
  const load = (id: string) => prisma.payRun.findUniqueOrThrow({ where: { id }, include: { payrollPeriod: true, payslips: { include: { lineItems: true }, orderBy: { id: "asc" } } } });
  const slipOf = async (id: string, who: Who) => (await load(id)).payslips.find((slip) => slip.employeeId === org.employee[who])!;
  const totals = (run: Awaited<ReturnType<typeof load>>) => [run.employeeCount, ...[run.totalGross, run.totalDeductions, run.totalNet].map(Number)];
  /** Gross, PAYE, NIS, Health Surcharge and net. */
  const figures = (slip: Awaited<ReturnType<typeof slipOf>>) => [slip.grossPay, slip.payeAmount, slip.nisEmployeeAmount, slip.healthSurchargeAmount, slip.netPay].map(Number);
  const bonus = async (payRunId: string, who: Who, amount: string) => ({ payRunId, payslipId: (await slipOf(payRunId, who)).id, lineType: "EARNING", code: "BONUS", label: "Bonus", amount, isTaxable: "on" });
  const history = async (id: string) => (await prisma.auditEvent.findMany({ where: { entityType: "PayRun", entityId: id }, orderBy: { createdAt: "asc" } })).map((event) => [event.userId, event.description]);
  /** A 1,000 loan taking 100 a month. */
  async function loan(who: Who) {
    const definition = await prisma.payrollComponentDefinition.create({ data: { organizationId: org.organizationId, code: `LOAN-${who}`, name: "Loan", kind: "DEDUCTION", category: "LOAN" } });
    const { id } = await prisma.employeePayrollRecurringItem.create({ data: { organizationId: org.organizationId, employeeId: org.employee[who], definitionId: definition.id, amount: 100, remainingBalance: 1000, startDate: day("2026-01-01") } });
    return async () => Number((await prisma.employeePayrollRecurringItem.findUniqueOrThrow({ where: { id } })).remainingBalance);
  }

  // Worked out by hand. October 2026 has four Mondays, and the year has 13 left
  // from its start. A TD1 takes off 7,500 a month and a twelfth of 70% of the
  // NIS for those 13 weeks; PAYE is 25% of the rest.
  const ANA = [20000, 3090.88, 720, 33, 16156.12]; // NIS 4 x 180; PAYE (20,000 - 7,500 - 136.50) x 25%
  const BEN = [8000, 107.94, 360, 33, 7499.06]; // NIS 4 x 90; PAYE (8,000 - 7,500 - 68.25) x 25%
  const BEN_ON_9000 = [9000, 357.94, 360, 33, 8249.06]; // still NIS class I; PAYE (9,000 - 7,500 - 68.25) x 25%
  const EVERYBODY = [6, 32000, 4344.82, 27655.18]; // and four people on 1,000 with nothing taken

  it("pays a month: one person makes it, another approves it, the first posts it", async () => {
    const id = await create();
    const made = await load(id);
    expect(made).toMatchObject({ status: "DRAFT", runKind: "REGULAR", payeeGroup: "EMPLOYEE", createdById: org.user.fin, approvedById: null, postedById: null });
    expect(made.payrollPeriod).toMatchObject({ periodKey: "2026-10", status: "OPEN" });
    expect(made.payslips.every((slip) => slip.status === "DRAFT")).toBe(true);
    expect(totals(made)).toEqual(EVERYBODY);

    await calculate(id);
    expect(figures(await slipOf(id, "ao1"))).toEqual(ANA);
    expect(figures(await slipOf(id, "ao2"))).toEqual(BEN);
    expect(figures(await slipOf(id, "sup"))).toEqual([1000, 0, 0, 0, 1000]);

    await approve(id);
    const approved = await load(id);
    expect(approved).toMatchObject({ status: "APPROVED", approvedById: org.user.gm, postedAt: null });
    expect(approved.payslips.every((slip) => slip.status === "DRAFT")).toBe(true);

    await post(id);
    const posted = await load(id);
    expect(browser.redirected).toBe(`/payroll/runs/${id}`);
    expect(posted).toMatchObject({ status: "POSTED", approvedById: org.user.gm, postedById: org.user.fin });
    expect(posted.payrollPeriod.status).toBe("CLOSED");
    expect(posted.payslips.every((slip) => slip.status === "POSTED")).toBe(true);
    expect(totals(posted)).toEqual(EVERYBODY);
    expect(figures(await slipOf(id, "ao1"))).toEqual(ANA);
    expect(figures(await slipOf(id, "ao2"))).toEqual(BEN);

    // Who did what is kept, and the notices are queued once.
    const events = await history(id);
    for (const [who, start] of [["fin", "Created draft"], ["fin", "Recalculated draft pay run"], ["gm", "Approved paysheet"], ["fin", "Posted pay run"]] as const) {
      expect(events.filter(([user, text]) => user === org.user[who] && text!.startsWith(start)), start).toHaveLength(1);
    }
    expect(await prisma.payEngineJob.count({ where: { organizationId: org.organizationId, kind: "POST_FOLLOW_UPS", payRunIds: { has: id } } })).toBe(1);
  });

  it("taxes a bonus added to the draft, and the totals follow", async () => {
    const id = await create();
    await works("fin", runs.addPayrollLineItem, await bonus(id, "ao2", "1000"));
    await approve(id);
    expect(figures(await slipOf(id, "ao2"))).toEqual(BEN_ON_9000);
    expect(totals(await load(id))).toEqual([6, 33000, 4594.82, 28405.18]);
    await post(id);
    expect(totals(await load(id))).toEqual([6, 33000, 4594.82, 28405.18]);
  });

  it("counts a bonus once when Pay rules say so: on the month's run, an extra run and the next month", async () => {
    await prisma.domainSetting.create({ data: { organizationId: org.organizationId, settingCode: PAY_RULES_SETTING_CODE, name: "Pay rules", moduleKey: "payroll", dataType: "JSON", status: "ACTIVE", value: { versions: [{ ...PAY_RULES_DEFAULT[0]!, bonusTax: "COUNT_ONCE" }] } } });
    await prisma.employmentContract.update({ where: { id: org.contract.ao2 }, data: { baseSalary: 7000 } });
    const id = await create();
    // 84,000 a year is under the 90,000 allowance: nothing on the usual pay.
    expect(figures(await slipOf(id, "ao2"))).toEqual([7000, 0, 360, 33, 6607]);
    await works("fin", runs.addPayrollLineItem, await bonus(id, "ao2", "10000"));
    await approve(id);
    // 94,000 less 90,000 and 70% of the NIS (4 x 180, then 9 x 90 = 1,530) is 2,929; x 25%.
    expect(figures(await slipOf(id, "ao2"))).toEqual([17000, 732.25, 720, 33, 15514.75]);
    await post(id);

    // 2,000 more on an extra run: every dollar of it is now over the allowance.
    const { buildOffCycleSnapshot } = await import("@/src/modules/payroll/services/posted-month");
    const { payrollPeriod } = await load(id);
    const extra = await buildOffCycleSnapshot({ employeeId: org.employee.ao2, periodStart: payrollPeriod.periodStart, periodEnd: payrollPeriod.periodEnd, lineItems: [{ lineType: "EARNING", code: "BONUS", label: "Second bonus", amount: 2000, isTaxable: true }] });
    expect(extra!.snapshot.payslip.deductions.map((line) => [line.code, line.amount])).toEqual([["PAYE", 500]]);

    // November knows about October's bonus, so the same 2,000 is taxed in full there too.
    await as("fin");
    expect(await press(runs.createMonthlyPayPeriod, { ...OCTOBER, periodKey: "2026-11" })).toBeUndefined();
    const november = browser.redirected.split("?")[0]!.split("/").at(-1)!;
    expect(Number((await slipOf(november, "ao2")).payeAmount)).toBe(0);
    await works("fin", runs.addPayrollLineItem, await bonus(november, "ao2", "2000"));
    expect(Number((await slipOf(november, "ao2")).payeAmount)).toBe(500);
  });

  it("gives no tax-free allowance to somebody with no TD1", async () => {
    await prisma.employeeTaxProfile.deleteMany({ where: { employeeId: org.employee.ao2 } });
    const id = await create();
    await approve(id);
    // PAYE on all of it: 8,000 x 25%.
    expect(figures(await slipOf(id, "ao2"))).toEqual([8000, 2000, 360, 33, 5607]);
  });

  it("lets only people with payroll access do each step", async () => {
    browser.session = null;
    refused(await press(runs.createMonthlyPayPeriod, OCTOBER), "sign-in has ended");
    await as("adm");
    refused(await press(runs.createMonthlyPayPeriod, OCTOBER), "don't have access");
    expect(await prisma.payRun.count({ where: { organizationId: org.organizationId } })).toBe(0);

    const id = await create();
    for (const action of [runs.recalculateDraftPayRun, runs.approveDraftPayRun, runs.postPayRun]) {
      await as("adm");
      refused(await press(action, { payRunId: id }), "don't have access");
    }
    // Sam prepares pay runs and never approves them, not even somebody else's.
    await as("sup");
    refused(await press(runs.approveDraftPayRun, { payRunId: id }), "approved by people with payroll.pay_runs.approve");
    expect(await load(id)).toMatchObject({ status: "DRAFT", approvedById: null });
  });

  it("never lets anybody who worked on a run approve it, or its approver post it", async () => {
    const id = await create();
    await as("fin");
    refused(await press(runs.approveDraftPayRun, { payRunId: id }), "You prepared this pay run");

    await approve(id);
    await as("gm");
    refused(await press(runs.postPayRun, { payRunId: id }), APPROVED_IT_REASON);
    expect(await load(id)).toMatchObject({ status: "APPROVED", postedAt: null });
  });

  it.each(["calculated it", "added a line to it"])("counts somebody who only %s as having prepared it", async (what) => {
    const id = await create();
    if (what === "calculated it") await calculate(id, "gm");
    else await works("gm", runs.addPayrollLineItem, await bonus(id, "ao1", "50"));
    await as("gm");
    refused(await press(runs.approveDraftPayRun, { payRunId: id }), "You prepared this pay run");
    expect((await load(id)).status).toBe("DRAFT");
  });

  it("asks for a fresh authenticator code before approving", async () => {
    const id = await create();
    await as("gm", 16);
    refused(await press(runs.approveDraftPayRun, { payRunId: id }), "Confirm it's you first");
    expect((await load(id)).status).toBe("DRAFT");
    await as("gm", 14);
    expect(await press(runs.approveDraftPayRun, { payRunId: id })).toMatchObject({ status: "success" });
  });

  it("keeps the steps in order, and changes nothing once a run is posted", async () => {
    const id = await create();
    await as("fin");
    refused(await press(runs.postPayRun, { payRunId: id }), "Only an approved paysheet can be posted");
    await approve(id);
    await as("gm");
    refused(await press(runs.approveDraftPayRun, { payRunId: id }), "already approved");
    await as("fin");
    refused(await press(runs.addPayrollLineItem, await bonus(id, "ao1", "50")), "This paysheet is approved");
    await post(id);

    const before = await load(id);
    const ana = await slipOf(id, "ao1");
    await as("fin");
    refused(await press(runs.recalculateDraftPayRun, { payRunId: id }), "already been posted");
    refused(await press(runs.postPayRun, { payRunId: id }), "Only an approved paysheet can be posted");
    refused(await press(runs.addPayrollLineItem, await bonus(id, "ao1", "50")), "only be added while the pay run is a draft");
    refused(await press(runs.excludePayslipFromPayRun, { payRunId: id, payslipId: ana.id, exclusionReason: "Test" }), "only be excluded from draft");
    await as("gm");
    refused(await press(runs.approveDraftPayRun, { payRunId: id }), "Only draft pay runs can be approved");
    expect(await load(id)).toEqual(before);

    // A later rise does not reach the payslip already posted.
    await prisma.employmentContract.update({ where: { id: org.contract.ao1 }, data: { baseSalary: 25000 } });
    expect(await load(id)).toEqual(before);
  });

  it("needs approving again when it is calculated after approval", async () => {
    const id = await create();
    await approve(id);
    await calculate(id);
    expect(await load(id)).toMatchObject({ status: "DRAFT", approvedById: null, approvedAt: null });
    await as("fin");
    refused(await press(runs.postPayRun, { payRunId: id }), "Only an approved paysheet can be posted");
  });

  it("does not post figures nobody approved: a rise after approval sends it back", async () => {
    const id = await create();
    await approve(id);
    await prisma.employmentContract.update({ where: { id: org.contract.ao2 }, data: { baseSalary: 9000 } });
    await as("fin");
    refused(await press(runs.postPayRun, { payRunId: id }), "Figures changed");
    const back = await load(id);
    expect(back).toMatchObject({ status: "DRAFT", approvedById: null, postedAt: null });
    expect(back.payslips.every((slip) => slip.status === "DRAFT")).toBe(true);

    await approve(id);
    await post(id);
    expect(figures(await slipOf(id, "ao2"))).toEqual(BEN_ON_9000);
  });

  it("does not post when somebody on it can no longer be paid", async () => {
    const id = await create();
    await approve(id);
    await prisma.employee.update({ where: { id: org.employee.ao1 }, data: { nisNumber: null } });
    await as("fin");
    refused(await press(runs.postPayRun, { payRunId: id }), /no longer payroll-ready[^]*Ana One/);
    const run = await load(id);
    expect(run).toMatchObject({ status: "APPROVED", postedAt: null });
    expect(run.payslips.every((slip) => slip.status === "DRAFT")).toBe(true);
  });

  it("pays nothing to somebody left out, and leaves their loan alone", async () => {
    const [anaOwes, benOwes] = [await loan("ao1"), await loan("ao2")];
    const id = await create();
    await works("fin", runs.excludePayslipFromPayRun, { payRunId: id, payslipId: (await slipOf(id, "ao2")).id, exclusionReason: "Paid by cheque" });
    await approve(id);
    await post(id);
    // Everybody but Ben, and 100 off Ana's loan.
    expect(totals(await load(id))).toEqual([5, 24000, 3943.88, 20056.12]);
    expect(await slipOf(id, "ao2")).toMatchObject({ status: "EXCLUDED", exclusionReason: "Paid by cheque" });
    expect([await anaOwes(), await benOwes()]).toEqual([900, 1000]);
  });

  it("makes one run for the month, however many people press the button", async () => {
    await as("fin");
    const results = await Promise.all([1, 2, 3].map(() => press(runs.createMonthlyPayPeriod, OCTOBER)));
    expect(results.filter((result) => result === undefined)).toHaveLength(1);
    for (const result of results.filter(Boolean)) refused(result, /already exists|just created/);
    refused(await press(runs.createMonthlyPayPeriod, OCTOBER), "already exists");
    expect(await prisma.payRun.count({ where: { organizationId: org.organizationId } })).toBe(1);
    expect(await prisma.payslip.count({ where: { organizationId: org.organizationId } })).toBe(6);
  });

  describe("numbers of cancelled pay runs", () => {
    const number = async (id: string) => (await load(id)).runNumber.split("-").at(-1);
    const make = async (month: string) => {
      await as("fin");
      expect(await press(runs.createMonthlyPayPeriod, { ...OCTOBER, periodKey: month })).toBeUndefined();
      return browser.redirected.split("?")[0]!.split("/").at(-1)!;
    };
    const cancel = (payRunId: string) => works("fin", runs.deleteDraftPayRun, { payRunId });
    const counter = async () => Number((await prisma.numberingSequence.findFirstOrThrow({ where: { organizationId: org.organizationId, sequenceCode: "PAY_RUN" } })).currentNumber);
    const setCounter = (currentNumber: number) => prisma.numberingSequence.updateMany({ where: { organizationId: org.organizationId, sequenceCode: "PAY_RUN" }, data: { currentNumber } });

    it("gives the next run the number of a cancelled one, draft or approved, and still shows who cancelled it", async () => {
      await make("2026-09");
      const october = await create();
      await cancel(october);
      expect(await counter()).toBe(1);
      const again = await create();
      expect(await number(again)).toBe("00002");
      await calculate(again);
      await approve(again);
      await cancel(again);
      expect(await number(await create())).toBe("00002");
      expect((await history(october)).at(-1)).toEqual([org.user.fin, expect.stringMatching(/^Deleted draft pay run .*-00002 for October 2026/)]);
      expect((await history(again)).at(-1)).toEqual([org.user.fin, expect.stringMatching(/^Deleted approved pay run .*-00002 for October 2026/)]);
    });

    it("leaves the gap while a later run exists, and closes it when that one is cancelled too", async () => {
      await make("2026-08");
      const september = await make("2026-09");
      const october = await create();
      await cancel(september);
      expect(await counter()).toBe(3);
      const november = await make("2026-11");
      expect(await number(november)).toBe("00004");
      await cancel(november);
      await cancel(october);
      expect(await counter()).toBe(1);
      expect(await number(await create())).toBe("00002");
    });

    it("never uses a posted run's number again", async () => {
      const october = await create();
      await calculate(october);
      await approve(october);
      await post(october);
      const { runNumber } = await load(october);
      await works("fin", runs.deleteDraftPayRun, { payRunId: october, confirmRunNumber: runNumber });
      await cancel(await create());
      expect(await counter()).toBe(1);
      expect(await number(await create())).toBe("00002");
    });

    it("closes a gap left by runs cancelled before this was added", async () => {
      await create();
      await cancel(await make("2026-11"));
      await cancel(await make("2026-12"));
      await setCounter(2);
      expect(await number(await make("2026-11"))).toBe("00002");
    });

    it("keeps a gap an administrator made in Settings", async () => {
      await create();
      await setCounter(99);
      const november = await make("2026-11");
      expect(await number(november)).toBe("00100");
      await cancel(november);
      expect(await number(await make("2026-11"))).toBe("00100");
    });

    it("gives everybody their own number when runs are made and cancelled at once", async () => {
      const october = await create();
      await as("fin");
      await Promise.all([
        press(runs.deleteDraftPayRun, { payRunId: october }),
        ...["2026-08", "2026-09", "2026-11"].map((periodKey) => press(runs.createMonthlyPayPeriod, { ...OCTOBER, periodKey })),
      ]);
      const left = await prisma.payRun.findMany({ where: { organizationId: org.organizationId }, select: { runNumber: true } });
      expect(left).toHaveLength(3);
      expect(new Set(left.map((run) => run.runNumber)).size).toBe(3);
    });

    it("does not cancel a run that was posted a moment before", async () => {
      const october = await create();
      const lookUp = prisma.payRun.findFirst.bind(prisma.payRun);
      const spy = vi.spyOn(prisma.payRun, "findFirst").mockImplementation(((args: Parameters<typeof lookUp>[0]) => lookUp(args).then(async (found) => {
        await prisma.payRun.update({ where: { id: october }, data: { status: "POSTED" } });
        return found;
      })) as unknown as typeof prisma.payRun.findFirst);
      await as("fin");
      const result = await press(runs.deleteDraftPayRun, { payRunId: october }).finally(() => spy.mockRestore());
      refused(result, "just changed by someone else");
      expect((await load(october)).status).toBe("POSTED");
    });
  });

  it("posts once when it is pressed twice, and takes the loan once", async () => {
    const owes = await loan("ao1");
    const id = await create();
    await approve(id);
    await as("fin");
    const results = await Promise.all([1, 2, 3].map(() => press(runs.postPayRun, { payRunId: id })));
    expect(results.filter((result) => result === undefined)).toHaveLength(1);
    expect((await load(id)).status).toBe("POSTED");
    expect(await owes()).toBe(900);
    expect((await history(id)).filter(([, text]) => text!.startsWith("Posted pay run"))).toHaveLength(1);
  });

  it("posts everything or nothing", async () => {
    const owes = await loan("ao1");
    const id = await create();
    await approve(id);
    const before = await load(id);
    browser.failAudit = "Posted pay run";
    await as("fin");
    refused(await press(runs.postPayRun, { payRunId: id }), "The pay run wasn't posted, and nobody's pay was changed.");
    const after = await load(id);
    expect(after).toMatchObject({ status: "APPROVED", approvedById: org.user.gm, postedAt: null, payrollPeriod: { status: "OPEN" } });
    expect(after.payslips.map((slip) => slip.status)).toEqual(before.payslips.map(() => "DRAFT"));
    expect(await owes()).toBe(1000);

    browser.failAudit = "";
    await post(id);
    expect(await owes()).toBe(900);
  });

  it("waits while the figures are being worked out in the background", async () => {
    const id = await create();
    const job = await prisma.payEngineJob.create({ data: { organizationId: org.organizationId, kind: "RATE_CHANGE_RECALC", payload: {}, payRunIds: [id] } });
    for (const [who, action] of [["fin", runs.recalculateDraftPayRun], ["gm", runs.approveDraftPayRun], ["fin", runs.postPayRun]] as const) {
      await as(who);
      refused(await press(action, { payRunId: id }), BUSY_RECALCULATING_REASON);
    }
    await prisma.payEngineJob.update({ where: { id: job.id }, data: { status: "DONE" } });
    await approve(id);
  });

  it("does not reach another organisation's pay run", async () => {
    const id = await create();
    const before = await load(id);
    const mine = org;
    const other = await makeDbOrg(prisma);
    const role = await prisma.userRole.findFirstOrThrow({ where: { userId: mine.user.gm } });
    await prisma.userRole.create({ data: { userId: other.user.gm, roleId: role.roleId } });
    await prisma.userMfaFactor.create({ data: { userId: other.user.gm, status: "ACTIVE", secretCiphertext: "made-up" } });
    org = other;
    await as("gm");
    org = mine;
    for (const action of [runs.recalculateDraftPayRun, runs.approveDraftPayRun, runs.postPayRun]) {
      refused(await press(action, { payRunId: id }), "couldn't find this pay run");
    }
    expect(await load(id)).toEqual(before);
  });
});
