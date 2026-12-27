/**
 * Days a year from employment profiles against a THROW-AWAY database
 * (HR_TEST_DATABASE_URL, migrations applied; never staging).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg, type Who } from "@/src/modules/governance/services/db-fixture";

const signedIn = vi.hoisted(() => ({ organizationId: "", userId: "", allowed: true }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({ getSessionOrganizationId: async () => signedIn.organizationId }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({
  requireActor: async () => (signedIn.allowed ? { ok: true, actor: { userId: signedIn.userId } } : { ok: false, message: "You don't have permission to do that." }),
}));
const TODAY = "2027-01-04";
vi.mock("@/src/lib/today", async (original) => ({ ...(await original<object>()), todayIsoDate: () => "2027-01-04" }));

const url = process.env.HR_TEST_DATABASE_URL;
const idle = { status: "idle", message: "" } as const;
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.append(key, value);
  return data;
};
type Amount = { leaveTypeId: string; daysPerYear: number; minimumServiceMonths?: number; maximumServiceMonths?: number; minimumSalary?: number; maximumSalary?: number };

describe.skipIf(!url)("days a year from employment profiles (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let actions: typeof import("./manage-employment-profiles");
  let plan: typeof import("@/src/modules/hr/services/profile-balances").planProfileBalances;
  let create: typeof import("@/src/modules/hr/services/create-contract-leave-balances").createContractLeaveBalances;
  let ensure: typeof import("@/src/modules/hr/services/rolling-leave-cycles").ensureRollingLeaveCyclesForContract;
  let accrue: typeof import("@/src/modules/hr/services/post-leave-accruals").postLeaveAccruals;
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let vacation: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    actions = await import("./manage-employment-profiles");
    plan = (await import("@/src/modules/hr/services/profile-balances")).planProfileBalances;
    create = (await import("@/src/modules/hr/services/create-contract-leave-balances")).createContractLeaveBalances;
    ensure = (await import("@/src/modules/hr/services/rolling-leave-cycles")).ensureRollingLeaveCyclesForContract;
    accrue = (await import("@/src/modules/hr/services/post-leave-accruals")).postLeaveAccruals;
  });
  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    Object.assign(signedIn, { organizationId: o.organizationId, userId: o.user.adm, allowed: true });
    vacation = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } })).id;
    await prisma.leaveEntitlementRule.create({ data: { organizationId: o.organizationId, leaveTypeId: vacation, name: "Everyone", annualEntitlement: 14, effectiveFrom: day("2020-01-01") } });
  });

  async function draft(name: string, amounts: Amount[]) {
    const made = await actions.createEmploymentProfile(idle, form({ name }));
    const version = await prisma.employmentProfileVersion.findFirstOrThrow({ where: { profileId: made.profileId! } });
    const saved = await actions.saveEmploymentProfileDraft(idle, form({ versionId: version.id, leave: JSON.stringify([{ leaveTypeId: vacation, isOffered: true }]), amounts: JSON.stringify(amounts.map((row) => ({ minimumServiceMonths: 0, ...row }))) }));
    return { id: made.profileId!, versionId: version.id, saved };
  }
  async function profile(name: string, amounts: Amount[], who: Who[] = ["ao1"]) {
    const made = await draft(name, amounts);
    expect(made.saved).toMatchObject({ status: "success" });
    expect(await actions.activateEmploymentProfileVersion(idle, form({ versionId: made.versionId, effectiveFrom: TODAY, reviewed: "on" }))).toMatchObject({ status: "success" });
    const data = form({ profileId: made.id, startsOn: TODAY, reason: "Signed terms", reviewed: "on" });
    for (const person of who) data.append("employeeId", o.employee[person]);
    expect(await actions.assignEmploymentProfile(idle, data)).toMatchObject({ status: "success" });
    return made;
  }
  const rows = (who: Who) => prisma.employeeLeaveBalance.findMany({ where: { employeeId: o.employee[who] }, orderBy: { cycleStart: "asc" } });
  const shown = (profileId: string) => plan(prisma, { organizationId: o.organizationId, profileId, today: TODAY });
  const apply = (profileId: string, chosen: { key: string; employeeId: string; from: number | null; to: number | null }[]) =>
    actions.applyEmploymentProfileDays(idle, form({ profileId, reason: "Board decision", chosen: JSON.stringify(chosen.map(({ key, employeeId, from, to }) => ({ key, employeeId, from, to }))) }));

  it("a new contract takes the days that fit; typed days and people without a profile do not change", async () => {
    await profile("Officers", [{ leaveTypeId: vacation, daysPerYear: 15, maximumSalary: 5000 }, { leaveTypeId: vacation, daysPerYear: 20, minimumSalary: 5000.01 }], ["ao1", "ao2"]);
    const contract = (who: Who, values: object) => prisma.employmentContract.create({ data: { employeeId: o.employee[who], contractType: "FIXED_TERM", status: "DRAFT", startDate: day("2027-02-01"), endDate: day("2028-01-31"), jobTitle: "Officer", baseSalary: 6000, ...values } });
    const days = async (id: string) => {
      await create(id);
      return (await prisma.employeeLeaveBalance.findMany({ where: { contractId: id } })).map((row) => [Number(row.entitlement), row.profileAmountId != null]);
    };
    expect(await days((await contract("ao1", {})).id)).toEqual([[20, true]]);
    expect(await days((await contract("ao1", { baseSalary: 5000 })).id)).toEqual([[15, true]]);
    expect(await days((await contract("ao2", { vacationLeaveDaysOverride: 17 })).id)).toEqual([[17, false]]);
    // A daily rate is not a month's salary, so no salary band fits it.
    expect(await days((await contract("ao2", { payBasis: "DAILY" })).id)).toEqual([[14, false]]);
    expect(await days((await contract("sup", {})).id)).toEqual([[14, false]]);
  });

  it("leaves balances alone until HR applies the days, then recalculating keeps them", async () => {
    await o.leave("ao1", { days: 3 });
    await ensure(o.contract.ao1, { asOf: day(TODAY) });
    const before = await rows("ao1");
    const p = await profile("Officers", [{ leaveTypeId: vacation, daysPerYear: 22 }]);
    await create(o.contract.ao1, null, { asOf: day(TODAY) });
    expect(await rows("ao1")).toEqual(before);

    const [line] = await shown(p.id);
    expect(line).toMatchObject({ state: "CHANGE", from: 14, to: 22, left: 22, cycleStart: "2027-01-01" });
    expect(await apply(p.id, [{ ...line!, from: 13 }])).toMatchObject({ status: "error", message: expect.stringContaining("Nothing was changed") });
    expect(await rows("ao1")).toEqual(before);
    expect(await apply(p.id, [line!])).toMatchObject({ status: "success" });
    const after = await rows("ao1");
    expect(after[0]).toEqual(before[0]);
    expect(after[1]).toMatchObject({ profileAmountId: line!.amountId });
    expect([Number(after[1]!.entitlement), Number(after[1]!.availableBalance)]).toEqual([22, 22]);
    expect(Number((await prisma.leaveBalanceTransaction.findFirstOrThrow({ where: { leaveBalanceId: after[1]!.id, referenceType: "EMPLOYMENT_PROFILE" } })).quantity)).toBe(8);
    expect((await shown(p.id))[0]).toMatchObject({ state: "SAME" });
    // Pressing twice, or from an old page, changes nothing more.
    expect(await apply(p.id, [line!])).toMatchObject({ status: "error" });
    await create(o.contract.ao1, null, { asOf: day(TODAY) });
    expect((await rows("ao1")).map((row) => Number(row.entitlement))).toEqual([20, 22]);
  });

  it("a contract-period balance keeps applied days when it is recalculated, until HR types others", async () => {
    await prisma.employmentContract.update({ where: { id: o.contract.ao1 }, data: { endDate: day("2028-12-31") } });
    await create(o.contract.ao1);
    const p = await profile("Officers", [{ leaveTypeId: vacation, daysPerYear: 20 }]);
    const [line] = await shown(p.id);
    expect(line).toMatchObject({ state: "CHANGE", from: 42, to: 60 });
    await apply(p.id, [line!]);
    await create(o.contract.ao1);
    expect((await rows("ao1")).map((row) => Number(row.entitlement))).toEqual([60]);
    await prisma.employmentContract.update({ where: { id: o.contract.ao1 }, data: { vacationLeaveDaysOverride: 45 } });
    await create(o.contract.ao1);
    expect((await rows("ao1")).map((row) => [Number(row.entitlement), row.profileAmountId])).toEqual([[45, null]]);
    expect((await shown(p.id))[0]).toMatchObject({ state: "CONTRACT" });
  });

  it("refuses to take back days already used, and leaves monthly build-up alone", async () => {
    await ensure(o.contract.ao1, { asOf: day(TODAY) });
    await ensure(o.contract.ao2, { asOf: day(TODAY) });
    const current = async (who: Who) => (await rows(who)).at(-1)!;
    await prisma.employeeLeaveBalance.update({ where: { id: (await current("ao1")).id }, data: { taken: 10, availableBalance: 4 } });
    await prisma.employeeLeaveBalance.update({ where: { id: (await current("ao2")).id }, data: { accrued: 1, availableBalance: 15 } });
    const p = await profile("Officers", [{ leaveTypeId: vacation, daysPerYear: 5 }], ["ao1", "ao2"]);
    const lines = (await shown(p.id)).filter((row) => row.cycleStart === "2027-01-01");
    expect(lines.map((row) => row.state).sort()).toEqual(["ACCRUES", "OVERDRAWN"]);
    for (const line of lines) expect(await apply(p.id, [line])).toMatchObject({ status: "error" });
  });

  it("later leave years follow the profile, step up with service, and get no monthly build-up", async () => {
    await prisma.leaveEntitlementRule.updateMany({ where: { leaveTypeId: vacation }, data: { accrualMethod: "MONTHLY" } });
    await profile("Officers", [{ leaveTypeId: vacation, daysPerYear: 16, maximumServiceMonths: 47 }, { leaveTypeId: vacation, daysPerYear: 21, minimumServiceMonths: 48 }]);
    await ensure(o.contract.ao1, { asOf: day("2029-01-02") });
    // 2026 and 2027 began before the profile started; 2028 is 48 months of service.
    expect((await rows("ao1")).map((row) => [row.cycleStart.getUTCFullYear(), Number(row.entitlement), row.profileAmountId != null])).toEqual([[2026, 0, false], [2027, 0, false], [2028, 21, true], [2029, 21, true]]);
    await accrue({ organizationId: o.organizationId, asOf: day("2028-03-01") });
    await accrue({ organizationId: o.organizationId, asOf: day("2027-03-01") });
    expect((await rows("ao1")).map((row) => Number(row.accrued) > 0)).toEqual([false, true, false, false]);
  });

  it("leave a profile does not offer gets no new days", async () => {
    const other = await prisma.leaveType.create({ data: { organizationId: o.organizationId, code: "STUDY", name: "Study leave", category: "OTHER" } });
    await prisma.leaveEntitlementRule.create({ data: { organizationId: o.organizationId, leaveTypeId: other.id, name: "Everyone", annualEntitlement: 5, effectiveFrom: day("2020-01-01") } });
    await profile("Officers", []);
    await ensure(o.contract.ao1, { asOf: day("2028-01-02") });
    expect((await rows("ao1")).filter((row) => row.leaveTypeId === other.id).map((row) => row.cycleStart.getUTCFullYear())).toEqual([2026, 2027]);
  });

  it("refuses overlapping amounts and people without permission; a new version copies the days", async () => {
    const bad = await draft("Overlap", [{ leaveTypeId: vacation, daysPerYear: 15 }, { leaveTypeId: vacation, daysPerYear: 20, minimumServiceMonths: 12 }]);
    expect(bad.saved).toMatchObject({ status: "error", message: expect.stringContaining("two amounts fit the same person") });
    expect(await prisma.employmentProfileAmount.count({ where: { versionId: bad.versionId } })).toBe(0);
    const p = await profile("Officers", [{ leaveTypeId: vacation, daysPerYear: 20, minimumSalary: 100 }]);
    await actions.newEmploymentProfileDraft(idle, form({ profileId: p.id }));
    const copy = await prisma.employmentProfileVersion.findFirstOrThrow({ where: { profileId: p.id, status: "DRAFT" }, include: { amounts: true } });
    expect(copy.amounts.map((row) => [Number(row.daysPerYear), Number(row.minimumSalary)])).toEqual([[20, 100]]);
    expect(await actions.saveEmploymentProfileDraft(idle, form({ versionId: p.versionId, leave: "[]", amounts: "[]" }))).toMatchObject({ status: "error" });
    signedIn.allowed = false;
    expect(await apply(p.id, [{ key: "x", employeeId: o.employee.ao1, from: 1, to: 2 }])).toMatchObject({ status: "error", message: expect.stringContaining("permission") });
  });
});
