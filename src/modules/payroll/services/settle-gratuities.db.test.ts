/**
 * A gratuity counts as paid only when a payslip on the posted run pays it.
 * Taking its line off, or leaving the person out, never marks it paid: it
 * stays approved and waits for another pay run.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const session = vi.hoisted(() => ({ organizationId: "", userId: "", redirected: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (original) => {
  const real = await original<typeof import("next/navigation")>();
  return { ...real, redirect: (to: string) => { session.redirected = to; return real.redirect(to); } };
});
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/lib/organization-scope", async (original) => ({ ...(await original<object>()), getSessionOrganizationId: async () => session.organizationId, requireSessionOrganizationId: async () => session.organizationId }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", async (original) => ({ ...(await original<object>()), requireActor: async () => ({ ok: true, actor: { userId: session.userId, can: () => true, canAny: () => true } }) }));
// Who is ready to be paid is not what these tests are about.
vi.mock("@/src/modules/payroll/data/get-payroll-readiness", async (original) => ({ ...(await original<object>()), getPayrollReadiness: async () => ({ rows: Object.values(people).map((employeeId) => ({ employeeId, isReady: true, blockingIssues: [] })) }) }));
vi.mock("@/src/modules/approvals/services/payroll-approval-guard", async (original) => ({ ...(await original<object>()), payrollTwoPersonRule: async () => false }));

let people: Record<string, string> = {};
const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Gratuity paid only by its own payslip line (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let gratuity: typeof import("@/src/modules/payroll/actions/manage-gratuity-settlement");
  let runs: typeof import("@/src/modules/payroll/actions/manage-pay-run");
  let org: Awaited<ReturnType<typeof makeDbOrg>>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
    prisma = (await import("@/lib/prisma")).prisma;
    gratuity = await import("@/src/modules/payroll/actions/manage-gratuity-settlement");
    runs = await import("@/src/modules/payroll/actions/manage-pay-run");
  }, 60_000);

  beforeEach(async () => {
    org = await makeDbOrg(prisma);
    people = org.employee;
    const { organizationId } = org;
    Object.assign(session, { organizationId, userId: org.user.fin });
    for (const id of Object.values(org.employee)) {
      await prisma.payrollProfile.create({ data: { employeeId: id, payFrequency: "MONTHLY", paymentMethod: "CASH", exemptFromNis: true, exemptFromPaye: true, exemptFromHealthSurcharge: true } });
    }
    await prisma.numberingSequence.create({ data: { organizationId, sequenceCode: "PAY_RUN", name: "Pay run", prefix: `PR${org.code}-` } });
    const from = day("2026-01-01");
    await prisma.payeTaxConfig.create({ data: { organizationId, taxYear: 2026, personalAllowanceAnnual: 90000, nisDeductiblePortion: 0.7, approvedDeductionCapAnnual: 60000, effectiveFrom: from, brackets: { create: [{ sortOrder: 1, upToAmount: 1000000, ratePercent: 25 }, { sortOrder: 2, ratePercent: 30 }] } } });
    await prisma.healthSurchargeConfig.create({ data: { organizationId, higherWeeklyAmount: 8.25, lowerWeeklyAmount: 4.8, weeklyEarningsThreshold: 109, monthlyEarningsThreshold: 469.99, effectiveFrom: from } });
    await prisma.nisEarningsClass.create({ data: { organizationId, classCode: "I", monthlyMin: 0, employeeWeeklyAmount: 90, employerWeeklyAmount: 180, effectiveFrom: from } });
    await prisma.employmentContract.update({ where: { id: org.contract.ao1 }, data: { endDate: day("2026-10-31"), gratuityEligible: true, gratuityRate: 20 } });
  });

  // Rates are read country-wide, so one test's must not reach the next.
  afterEach(async () => {
    const mine = { where: { organizationId: org.organizationId } };
    await prisma.payeTaxConfig.deleteMany(mine);
    await prisma.healthSurchargeConfig.deleteMany(mine);
    await prisma.nisEarningsClass.deleteMany(mine);
  });

  const idle = { status: "idle", message: "" } as const;
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  };
  const ok = (result: { status: string; message: string } | undefined) => expect(result?.status, result?.message).toBe("success");
  const settlement = () => prisma.employeeGratuitySettlement.findUniqueOrThrow({ where: { contractId: org.contract.ao1 } });
  const load = (id: string) => prisma.payRun.findUniqueOrThrow({ where: { id }, include: { payslips: { include: { lineItems: true } } } });
  const slipOf = async (id: string) => (await load(id)).payslips.find((slip) => slip.employeeId === org.employee.ao1)!;
  const lineOf = async (id: string, code: string) => (await slipOf(id)).lineItems.find((line) => line.code === code)!;
  const remove = async (payRunId: string, code: string) => runs.deletePayrollLineItem(idle, form({ payRunId, lineItemId: (await lineOf(payRunId, code)).id }));
  const leaveOut = async (payRunId: string) => runs.excludePayslipFromPayRun(idle, form({ payRunId, payslipId: (await slipOf(payRunId)).id, exclusionReason: "Checking hours" }));
  async function redirects(action: Promise<{ message?: string } | undefined>) {
    const result = await action.catch((error: { digest?: string }) => {
      if (error.digest?.startsWith("NEXT_REDIRECT")) return undefined;
      throw error;
    });
    expect(result, JSON.stringify(result)).toBeUndefined();
  }
  /** A draft October run with the approved gratuity on it. */
  async function runWithGratuity(taxed = false) {
    ok(await gratuity.recalculateGratuitySettlement(idle, form({ contractId: org.contract.ao1 })));
    if (taxed) {
      const { id, grossAmount } = await settlement();
      await prisma.employeeGratuitySettlement.update({ where: { id }, data: { taxAmount: 100, netAmount: Number(grossAmount) - 100 } });
    }
    ok(await gratuity.approveGratuitySettlement(idle, form({ settlementId: (await settlement()).id })));
    await redirects(runs.createMonthlyPayPeriod(idle, form({ periodKey: "2026-10", payeeGroup: "EMPLOYEE" })));
    const id = session.redirected.split("?")[0]!.split("/").at(-1)!;
    ok(await gratuity.scheduleGratuitySettlement(idle, form({ settlementId: (await settlement()).id, payRunId: id })));
    return id;
  }
  /** Works the run out, approves it and posts it. */
  async function post(id: string) {
    ok(await runs.recalculateDraftPayRun(idle, form({ payRunId: id })));
    await prisma.payRun.update({ where: { id }, data: { status: "APPROVED", approvedAt: new Date(), approvedById: org.user.gm } });
    await redirects(runs.postPayRun(idle, form({ payRunId: id })));
    expect((await load(id)).status).toBe("POSTED");
  }
  async function finalPayTask() {
    const exit = await prisma.employeeOffboardingCase.create({
      data: { organizationId: org.organizationId, employeeId: org.employee.ao1, caseNumber: `EX-${org.code}`, status: "OPEN", reasonCode: "RESIGNATION", tasks: { create: { code: "FINAL_PAY_CHECK", label: "Final pay" } } },
      include: { tasks: true },
    });
    return () => prisma.employeeOffboardingTask.findUniqueOrThrow({ where: { id: exit.tasks[0]!.id } });
  }

  it("is paid, and closes the leaver's final pay check, when its payslip carries it", async () => {
    const task = await finalPayTask();
    await post(await runWithGratuity());
    expect(await settlement()).toMatchObject({ status: "PAID", paidAt: expect.any(Date) });
    expect((await task()).status).toBe("COMPLETED");
  });

  it("comes off the run, still approved, when its line is removed", async () => {
    const task = await finalPayTask();
    const id = await runWithGratuity(true);
    const before = await settlement();
    expect(await remove(id, "GRATUITY")).toMatchObject({ status: "success", message: expect.stringContaining("still approved") });
    expect(await settlement()).toMatchObject({ status: "APPROVED", payRunId: null, payslipId: null, scheduledAt: null, approvedAt: before.approvedAt, approvedByUserId: before.approvedByUserId });
    // Its tax went with it.
    expect((await slipOf(id)).lineItems).toEqual([]);
    const run = await load(id);
    expect(Number(run.totalNet)).toBe(Number(run.payslips.reduce((sum, slip) => sum + Number(slip.netPay), 0).toFixed(2)));

    await post(id);
    expect(await settlement()).toMatchObject({ status: "APPROVED", paidAt: null, payRunId: null });
    expect((await task()).status).toBe("PENDING");
  });

  it("keeps the tax while the gratuity is on the payslip", async () => {
    const id = await runWithGratuity(true);
    const before = await slipOf(id);
    expect(await remove(id, "GRATUITY_TAX")).toMatchObject({ status: "error", message: expect.stringContaining("Remove the gratuity") });
    expect(await slipOf(id)).toEqual(before);
    expect((await settlement()).status).toBe("SCHEDULED");
  });

  it("goes back to approved when the person is left out and the run is posted", async () => {
    const task = await finalPayTask();
    const id = await runWithGratuity();
    const left = await leaveOut(id);
    await post(id);
    expect(await settlement()).toMatchObject({ status: "APPROVED", paidAt: null, payRunId: null, payslipId: null, approvedAt: expect.any(Date) });
    expect((await task()).status).toBe("PENDING");
    expect(left).toMatchObject({ status: "success", message: expect.stringContaining("gratuity is not paid") });
  });

  it("takes an approved final pay that was left out off the posted run with it, so both can go on another", async () => {
    const id = await runWithGratuity(true);
    const slip = await slipOf(id);
    const exit = await prisma.employeeOffboardingCase.create({ data: { organizationId: org.organizationId, employeeId: org.employee.ao1, caseNumber: `EX-${org.code}`, status: "OPEN", reasonCode: "RESIGNATION", lastWorkingDate: day("2026-10-31") } });
    const finalPay = await prisma.finalPay.create({ data: { organizationId: org.organizationId, employeeId: org.employee.ao1, offboardingCaseId: exit.id, status: "APPROVED", approvedAt: new Date(), approvedByUserId: org.user.gm, payRunId: id, payslipId: slip.id, placedLineIds: slip.lineItems.map((line) => line.id) } });

    // While it is on the run, only the final pay page changes it.
    expect(await remove(id, "GRATUITY")).toMatchObject({ status: "error", message: expect.stringContaining("Take it back") });
    expect((await slipOf(id)).lineItems).toHaveLength(2);

    ok(await leaveOut(id));
    await post(id);
    expect(await prisma.finalPay.findUniqueOrThrow({ where: { id: finalPay.id } })).toMatchObject({ status: "APPROVED", paidAt: null, payRunId: null, placedLineIds: [] });
    expect(await settlement()).toMatchObject({ status: "APPROVED", payRunId: null });
  });

  it("shows up in the owner's read-only check only when no payslip paid it", async () => {
    const { readFileSync } = await import("node:fs");
    const query = readFileSync("scripts/payroll/check-paid-gratuities.sql", "utf8").match(/^WITH[\s\S]*?;/m)![0].replace(/;$/, "");
    const { employeeNumber } = await prisma.employee.findUniqueOrThrow({ where: { id: org.employee.ao1 }, select: { employeeNumber: true } });
    const found = async () => (await prisma.$queryRawUnsafe<Record<string, unknown>[]>(query)).filter((row) => row.Employee === employeeNumber).map((row) => row["What to check"]);
    const id = await runWithGratuity();
    await post(id);
    expect(await found()).toEqual([]);
    const slip = await slipOf(id);
    await prisma.payslip.update({ where: { id: slip.id }, data: { status: "EXCLUDED" } });
    expect(await found()).toEqual(["The person was left out of that pay run"]);
    await prisma.payslip.update({ where: { id: slip.id }, data: { status: "POSTED" } });
    await prisma.payrollLineItem.deleteMany({ where: { payslipId: slip.id } });
    expect(await found()).toEqual(["Their payslip has no gratuity on it"]);
  });

  it("is paid when the person is left out, then put back before posting", async () => {
    const id = await runWithGratuity();
    ok(await leaveOut(id));
    ok(await runs.reincludePayslipInPayRun(idle, form({ payRunId: id, payslipId: (await slipOf(id)).id })));
    await post(id);
    expect((await settlement()).status).toBe("PAID");
  });

  it("is not paid by a run left with the line already gone", async () => {
    // Drafts from before this rule: the line was removed but the gratuity stayed on the run.
    const id = await runWithGratuity();
    await prisma.payrollLineItem.delete({ where: { id: (await lineOf(id, "GRATUITY")).id } });
    await post(id);
    expect(await settlement()).toMatchObject({ status: "APPROVED", payRunId: null });
  });
});
