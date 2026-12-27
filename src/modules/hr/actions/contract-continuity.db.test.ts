/**
 * Unused leave going into a renewal, and earlier service HR counts, through
 * the real job and actions, against a THROW-AWAY database (HR_TEST_DATABASE_URL).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const me = vi.hoisted(() => ({ organizationId: "", userId: "", employeeId: null as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({ requireActor: async () => ({ ok: true, actor: { userId: me.userId, employeeId: me.employeeId } }) }));
vi.mock("@/src/modules/auth/lib/organization-scope", async (original) => ({ ...(await original<object>()), getSessionOrganizationId: async () => me.organizationId, requireSessionOrganizationId: async () => me.organizationId }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("contract continuity (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let close: typeof import("@/src/modules/hr/services/post-leave-carry-forward").postLeaveCarryForwards;
  let service: typeof import("./manage-recognised-service").saveRecognisedService;
  let settings: typeof import("./save-leave-year-settings").saveLeaveCountingSettings;
  let start: typeof import("@/src/modules/hr/services/leave-service").loadServiceStart;
  let grants: typeof import("@/src/modules/hr/services/leave-grant-rules").loadLeaveGrantRules;
  let lost: typeof import("@/src/modules/hr/services/contract-renewal").daysLostAtContractEnd;
  let payouts: typeof import("@/src/modules/payroll/data/get-leave-payout-balances").loadLeavePayoutBalances;
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let person: string;
  let vacation: string;
  let oldContract: string;
  let oldBalance: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    close = (await import("@/src/modules/hr/services/post-leave-carry-forward")).postLeaveCarryForwards;
    service = (await import("./manage-recognised-service")).saveRecognisedService;
    settings = (await import("./save-leave-year-settings")).saveLeaveCountingSettings;
    start = (await import("@/src/modules/hr/services/leave-service")).loadServiceStart;
    grants = (await import("@/src/modules/hr/services/leave-grant-rules")).loadLeaveGrantRules;
    lost = (await import("@/src/modules/hr/services/contract-renewal")).daysLostAtContractEnd;
    payouts = (await import("@/src/modules/payroll/data/get-leave-payout-balances")).loadLeavePayoutBalances;
  }, 60_000);

  const form = (data: Record<string, string>) => {
    const f = new FormData();
    for (const [key, value] of Object.entries(data)) f.set(key, value);
    return f;
  };
  const idle = { status: "idle" as const, message: "" };
  const contract = (startDate: string, endDate: string, status: "ACTIVE" | "EXPIRED" | "DRAFT", changeType: "INITIAL" | "RENEWAL" = "RENEWAL") =>
    prisma.employmentContract.create({ data: { employeeId: person, contractType: "FIXED_TERM", changeType, status, startDate: day(startDate), endDate: day(endDate), jobTitle: "Officer", baseSalary: 8000 }, select: { id: true } }).then((row) => row.id);
  const balance = (contractId: string, from: string, to: string, days: number) =>
    prisma.employeeLeaveBalance.create({ data: { employeeId: person, contractId, leaveTypeId: vacation, cycleStart: day(from), cycleEnd: day(to), entitlement: days, availableBalance: days, leaveYearBasis: "CONTRACT_YEAR" }, select: { id: true } }).then((row) => row.id);
  const read = (id: string) => prisma.employeeLeaveBalance.findUniqueOrThrow({ where: { id } }).then((row) => ({ available: Number(row.availableBalance), carried: Number(row.carriedForward), expired: Number(row.expired) }));
  const run = (asOf: string) => close({ asOf: day(asOf), organizationId: o.organizationId });
  const breakOf = (days: number, serviceFrom = "HIRE_DATE") => settings(idle, form({ partMonths: "WHOLE_MONTH", serviceMonths: "COMPLETED", serviceFrom, serviceBreakDays: String(days) }));

  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    Object.assign(me, { organizationId: o.organizationId, userId: o.user.adm, employeeId: o.employee.adm });
    vacation = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId, code: "VAC" } })).id;
    await prisma.leaveType.update({ where: { id: vacation }, data: { carryForwardAllowed: true, carryForwardLimit: 5, carryIntoRenewal: true } });
    person = (await prisma.employee.create({ data: { organizationId: o.organizationId, employeeNumber: `CC-${Date.now()}`, firstName: "Casey", lastName: "Renewal", hireDate: day("2024-01-01"), employmentType: "CONTRACT", employmentStatus: "ACTIVE", workforceCategory: "EMPLOYEE" }, select: { id: true } })).id;
    oldContract = await contract("2024-01-01", "2025-12-31", "EXPIRED", "INITIAL");
    oldBalance = await balance(oldContract, "2025-01-01", "2025-12-31", 8);
  });

  it("carries unused days into a renewal, up to the limit, once", async () => {
    const next = await contract("2026-01-01", "2027-12-31", "ACTIVE");
    const opened = await balance(next, "2026-01-01", "2026-12-31", 15);
    await run("2026-01-01");
    await run("2026-01-02");
    expect(await read(opened)).toEqual({ available: 20, carried: 5, expired: 0 });
    expect(await read(oldBalance)).toEqual({ available: 0, carried: 0, expired: 3 });
  });

  it("loses them at the contract end when the leave type does not carry into a renewal, as before", async () => {
    await prisma.leaveType.update({ where: { id: vacation }, data: { carryIntoRenewal: false } });
    const next = await contract("2026-01-01", "2027-12-31", "ACTIVE");
    const opened = await balance(next, "2026-01-01", "2026-12-31", 15);
    await run("2026-01-01");
    expect(await read(opened)).toEqual({ available: 15, carried: 0, expired: 0 });
    expect(await read(oldBalance)).toEqual({ available: 0, carried: 0, expired: 8 });
  });

  it("treats a contract after a longer break as new employment", async () => {
    const next = await contract("2026-02-01", "2027-12-31", "ACTIVE");
    const opened = await balance(next, "2026-02-01", "2027-01-31", 15);
    expect((await breakOf(30)).status).toBe("success");
    await run("2026-02-02");
    expect((await read(opened)).carried).toBe(0);
    expect((await read(oldBalance)).expired).toBe(8);
  });

  it("carries over a break the setting allows", async () => {
    const next = await contract("2026-02-01", "2027-12-31", "ACTIVE");
    const opened = await balance(next, "2026-02-01", "2027-01-31", 15);
    await breakOf(31);
    await run("2026-02-02");
    expect((await read(opened)).carried).toBe(5);
  });

  it("holds the days while a renewal may still come or is waiting for approval", async () => {
    await breakOf(10);
    await run("2026-01-05");
    expect(await read(oldBalance)).toEqual({ available: 8, carried: 0, expired: 0 });
    const draft = await contract("2026-01-08", "2027-12-31", "DRAFT");
    await run("2026-03-01");
    expect((await read(oldBalance)).available).toBe(8);
    await prisma.employmentContract.update({ where: { id: draft }, data: { status: "CANCELLED" } });
    await run("2026-03-02");
    expect((await read(oldBalance)).expired).toBe(8);
  });

  it("warns about and pays out only what a renewal does not take", async () => {
    await prisma.leaveType.update({ where: { id: vacation }, data: { payOutAtContractEnd: true } });
    const type = await prisma.leaveType.findUniqueOrThrow({ where: { id: vacation } });
    const ask = () => lost(prisma, { contractId: oldContract, organizationId: o.organizationId, available: 8, leaveYearBasis: "CONTRACT_YEAR", leaveType: type });
    const pay = async () => (await payouts({ contracts: [{ id: oldContract, employeeId: person, startDate: day("2024-01-01"), endDate: day("2025-12-31"), terminationDate: null }], periodStart: day("2025-12-01"), periodEnd: day("2025-12-31") })).get(oldContract)!.candidates[0]!.goesIntoRenewal;
    expect([await ask(), await pay()]).toEqual([8, false]);
    await contract("2026-01-01", "2027-12-31", "ACTIVE");
    expect([await ask(), await pay()]).toEqual([3, true]);
  });

  it("counts service the chosen way in the days a leave rule gives", async () => {
    const next = await contract("2026-01-20", "2027-12-31", "ACTIVE");
    await prisma.leaveEntitlementRule.deleteMany({ where: { leaveTypeId: vacation } });
    const rule = (minimumServiceMonths: number, annualEntitlement: number) => prisma.leaveEntitlementRule.create({ data: { organizationId: o.organizationId, leaveTypeId: vacation, name: `From ${minimumServiceMonths}`, minimumServiceMonths, annualEntitlement, effectiveFrom: day("2020-01-01"), accrualMethod: "ANNUAL_GRANT" } });
    await rule(0, 15);
    await rule(24, 20);
    const { loadOrganizationLeaveCounting } = await import("@/src/modules/hr/services/rolling-leave-cycles");
    const days = async () =>
      (await grants(prisma, { contractId: next, employeeId: person, organizationId: o.organizationId, employmentType: "CONTRACT", hireDate: day("2024-01-01"), leaveTypeIds: [vacation], counting: await loadOrganizationLeaveCounting(prisma, o.organizationId) })).ruleFor(vacation, day("2026-01-20"))?.annualEntitlement;
    expect(await days()).toBe(20);
    await breakOf(5, "UNBROKEN");
    expect(await days()).toBe(15);
    await breakOf(19, "UNBROKEN");
    expect(await days()).toBe(20);
    await breakOf(19, "CONTRACT");
    expect(await days()).toBe(15);
  });

  it("counts earlier service for one person, keeps history, and stops when they come back anew", async () => {
    const counting = { serviceFrom: "HIRE_DATE" as const, serviceBreakDays: 0 };
    const from = async (hire = "2024-01-01") => (await start(prisma, { id: person, hireDate: day(hire) }, counting))(day("2026-06-01"))?.toISOString().slice(0, 10);
    const save = (data: Record<string, string>) => service(idle, form({ employeeId: person, reason: "Service at the ministry", authority: "Board minute 4", ...data }));
    expect((await save({ serviceFrom: "2024-02-01" })).fieldErrors?.serviceFrom).toContain("before their hire date");
    expect((await save({ serviceFrom: "2019-05-01", authority: "" })).status).toBe("error");
    expect((await save({ serviceFrom: "2019-05-01" })).status).toBe("success");
    expect((await save({ serviceFrom: "2018-05-01" })).status).toBe("success");
    expect(await from()).toBe("2018-05-01");
    expect(await from("2026-03-01")).toBe("2026-03-01");
    expect((await save({ intent: "stop" })).status).toBe("success");
    expect(await from()).toBe("2024-01-01");
    expect(await prisma.employeeRecognisedService.count({ where: { employeeId: person } })).toBe(2);
    expect(await prisma.employee.findUniqueOrThrow({ where: { id: person }, select: { hireDate: true } })).toEqual({ hireDate: day("2024-01-01") });
    me.employeeId = person;
    expect((await save({ serviceFrom: "2018-05-01" })).status).toBe("error");
  });
});
