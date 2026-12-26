/**
 * Undoing a gratuity approval: it goes back to be worked out again, comes off
 * a draft pay run so it is never paid at the old amount or twice, is held by
 * an approved or posted run, and only one of two people can do it.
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

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("Undo a gratuity approval (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let gratuity: typeof import("@/src/modules/payroll/actions/manage-gratuity-settlement");
  let runs: typeof import("@/src/modules/payroll/actions/manage-pay-run");
  let approvals: typeof import("@/src/modules/payroll/data/get-gratuity-approvals");
  let paid: typeof import("./settle-gratuities");
  let org: Awaited<ReturnType<typeof makeDbOrg>>;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.BANK_ACCOUNT_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
    prisma = (await import("@/lib/prisma")).prisma;
    gratuity = await import("@/src/modules/payroll/actions/manage-gratuity-settlement");
    runs = await import("@/src/modules/payroll/actions/manage-pay-run");
    approvals = await import("@/src/modules/payroll/data/get-gratuity-approvals");
    paid = await import("./settle-gratuities");
  }, 60_000);

  beforeEach(async () => {
    org = await makeDbOrg(prisma);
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
    // A contract that ended, with gratuity on it.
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
  const settlement = () => prisma.employeeGratuitySettlement.findUniqueOrThrow({ where: { contractId: org.contract.ao1 } });
  const workOut = () => gratuity.recalculateGratuitySettlement(idle, form({ contractId: org.contract.ao1 }));
  const approve = async () => gratuity.approveGratuitySettlement(idle, form({ settlementId: (await settlement()).id }));
  const undo = async (reason = "Wrong salary") => gratuity.undoGratuityApproval(idle, form({ settlementId: (await settlement()).id, reason }));
  const schedule = async (payRunId: string) => gratuity.scheduleGratuitySettlement(idle, form({ settlementId: (await settlement()).id, payRunId }));
  const ok = (result: { status: string; message: string } | undefined) => expect(result?.status, result?.message).toBe("success");
  async function approved() {
    ok(await workOut());
    ok(await approve());
  }
  async function draftRun() {
    const result = await runs.createMonthlyPayPeriod(idle, form({ periodKey: "2026-10", payeeGroup: "EMPLOYEE" })).catch((error: { digest?: string }) => {
      if (error.digest?.startsWith("NEXT_REDIRECT")) return undefined;
      throw error;
    });
    expect(result, JSON.stringify(result)).toBeUndefined();
    return session.redirected.split("?")[0]!.split("/").at(-1)!;
  }
  const load = (id: string) => prisma.payRun.findUniqueOrThrow({ where: { id }, include: { payslips: { include: { lineItems: true } } } });

  it("goes back to be worked out, corrected and approved again, and keeps who did what", async () => {
    await approved();
    const before = await settlement();
    expect(await workOut()).toMatchObject({ status: "error", message: expect.stringContaining("choose Undo approval first") });

    session.userId = org.user.gm;
    expect(await undo("")).toMatchObject({ status: "error" });
    ok(await undo());
    expect(await settlement()).toMatchObject({ status: "CALCULATED", approvedAt: null, approvedByUserId: null });

    await prisma.employmentContract.update({ where: { id: org.contract.ao1 }, data: { baseSalary: 2000 } });
    await approved();
    const after = await settlement();
    expect(Number(after.grossAmount)).toBe(Number(before.grossAmount) * 2);

    const history = (await approvals.getGratuityApprovals([after])).get(after.id)!;
    expect(history.map((entry) => entry.steps.map((step) => step.action))).toEqual([["Approved", "Approval undone"], ["Approved"]]);
    expect(history[0]!.reason).toBe("Wrong salary");
    expect(history[0]!.steps.every((step) => step.name && step.at)).toBe(true);
    expect(history[0]!.steps[0]!.name).not.toBe(history[0]!.steps[1]!.name);
  });

  it("comes off a draft pay run with the run's totals put right", async () => {
    await approved();
    const id = await draftRun();
    const clean = await load(id);
    ok(await schedule(id));
    expect(Number((await load(id)).totalNet)).toBeGreaterThan(Number(clean.totalNet));

    ok(await undo());
    const run = await load(id);
    expect(run.status).toBe("DRAFT");
    expect(run.payslips.flatMap((slip) => slip.lineItems)).toEqual([]);
    expect(Number(run.totalNet)).toBe(Number(clean.totalNet));
    expect(Number(run.payslips.reduce((sum, slip) => sum + Number(slip.netPay), 0).toFixed(2))).toBe(Number(run.totalNet));
    expect(await settlement()).toMatchObject({ status: "CALCULATED", payRunId: null, payslipId: null });

    // Posting the run now pays no gratuity and marks nothing paid.
    expect(await prisma.$transaction((tx) => paid.settleGratuitiesForPayRun(tx, { payRunId: id, runNumber: run.runNumber, postedAt: new Date(), actorUserId: org.user.fin, metadata: {} as never }))).toEqual({ paid: 0, notPaid: 0 });
  });

  it("removes a payslip that held only the gratuity, instead of paying a whole month", async () => {
    await approved();
    const period = await prisma.payrollPeriod.findFirstOrThrow({ where: { payRuns: { some: { id: await draftRun() } } } });
    const off = await prisma.payRun.create({ data: { organizationId: org.organizationId, payrollPeriodId: period.id, runNumber: `OFF-${org.code}`, runKind: "OFF_CYCLE", status: "DRAFT" } });
    ok(await schedule(off.id));
    expect((await load(off.id)).payslips).toHaveLength(1);
    ok(await undo());
    const run = await load(off.id);
    expect(run.payslips).toHaveLength(0);
    expect([run.employeeCount, Number(run.totalNet)]).toEqual([0, 0]);
  });

  it.each(["APPROVED", "POSTED"] as const)("changes nothing when the pay run is %s, for undo and for void", async (status) => {
    await approved();
    const id = await draftRun();
    ok(await schedule(id));
    await prisma.payRun.update({ where: { id }, data: { status } });
    const [slips, before] = [(await load(id)).payslips, await settlement()];
    const says = status === "APPROVED" ? "Calculate all employees" : "correction pay run";
    expect(await undo()).toMatchObject({ status: "error", message: expect.stringContaining(says) });
    expect(await gratuity.voidGratuitySettlement(idle, form({ settlementId: before.id, reason: "x" }))).toMatchObject({ status: "error", message: expect.stringContaining(says) });
    expect((await load(id)).payslips).toEqual(slips);
    expect(await settlement()).toEqual(before);
  });

  it("lets only one of two people act at once", async () => {
    await approved();
    const both = await Promise.all([undo("one"), undo("two")]);
    expect(both.filter((result) => result.status === "success")).toHaveLength(1);
    const { id } = await settlement();
    expect(await prisma.auditEvent.count({ where: { entityId: id, newValues: { path: ["approvalUndone"], equals: true } } })).toBe(1);

    ok(await approve());
    const run = await draftRun();
    const [added, undone] = await Promise.all([schedule(run), undo("three")]);
    expect([added, undone].some((result) => result.status === "success")).toBe(true);
    const now = await settlement();
    const lines = (await load(run)).payslips.flatMap((slip) => slip.lineItems);
    // Either it is on the run with its line, or it is off it with none.
    expect(lines.length > 0).toBe(now.status === "SCHEDULED");
  });
});
