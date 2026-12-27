/**
 * Leave that takes days from another leave, and calendar-day counting, through
 * the real actions, against a THROW-AWAY database (HR_TEST_DATABASE_URL).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const me = vi.hoisted(() => ({ organizationId: "", userId: "", employeeId: null as string | null, permissions: ["leave.manage"], scope: { kind: "all" } as object }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/lib/today", async (original) => ({ ...(await original<object>()), todayIsoDate: () => "2026-12-14" }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => {
  const actor = () => ({ userId: me.userId, employeeId: me.employeeId, permissions: me.permissions, can: (code: string) => me.permissions.includes(code), canAny: (...codes: string[]) => codes.some((code) => me.permissions.includes(code)) });
  return { requireActor: async () => ({ ok: true, actor: actor() }), getUserCapabilities: async () => actor() };
});
vi.mock("@/src/modules/auth/data/get-current-user", () => {
  const user = async () => ({ id: me.userId, organizationId: me.organizationId, employeeId: me.employeeId, isActive: true, firstName: "Test", lastName: "Person" });
  return { requireCurrentUser: user, getCurrentUser: user };
});
vi.mock("@/src/modules/auth/lib/organization-scope", async (original) => ({ ...(await original<object>()), getSessionOrganizationId: async () => me.organizationId, requireSessionOrganizationId: async () => me.organizationId }));
vi.mock("@/src/modules/hr/data/leave-on-behalf-scope", () => ({ getLeaveOnBehalfScope: async () => me.scope }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("leave that takes days from another leave (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let create: typeof import("./create-leave-request").createLeaveRequest;
  let types: typeof import("./manage-leave-type");
  let settle: typeof import("@/src/modules/hr/services/settle-leave-balance").settleLeaveBalance;
  let applyDates: typeof import("@/src/modules/hr/services/change-leave-dates").applyLeaveDates;
  let check: typeof import("@/src/modules/hr/services/validate-contract-leave-request").validateContractLeaveRequest;
  let change: typeof import("@/src/modules/governance/services/leave-change-subject").leaveChangeSubject;
  let usage: typeof import("@/src/modules/hr/data/get-employee-leave-year-usage").getEmployeeLeaveYearUsage;
  let formData: typeof import("@/src/modules/hr/data/get-new-leave-request-data").getNewLeaveRequestData;
  let forecast: typeof import("@/src/modules/hr/lib/leave-forecast").forecastLeave;
  let quantities: typeof import("@/src/modules/hr/services/leave-balance-quantity");
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let vacation: string;
  let casual: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    create = (await import("./create-leave-request")).createLeaveRequest;
    types = await import("./manage-leave-type");
    settle = (await import("@/src/modules/hr/services/settle-leave-balance")).settleLeaveBalance;
    applyDates = (await import("@/src/modules/hr/services/change-leave-dates")).applyLeaveDates;
    check = (await import("@/src/modules/hr/services/validate-contract-leave-request")).validateContractLeaveRequest;
    change = (await import("@/src/modules/governance/services/leave-change-subject")).leaveChangeSubject;
    usage = (await import("@/src/modules/hr/data/get-employee-leave-year-usage")).getEmployeeLeaveYearUsage;
    formData = (await import("@/src/modules/hr/data/get-new-leave-request-data")).getNewLeaveRequestData;
    forecast = (await import("@/src/modules/hr/lib/leave-forecast")).forecastLeave;
    quantities = await import("@/src/modules/hr/services/leave-balance-quantity");
  }, 60_000);

  const hr = () => Object.assign(me, { userId: o.user.adm, employeeId: o.employee.adm, permissions: ["leave.manage"], scope: { kind: "all" } });
  const cycle = { cycleStart: day("2026-01-01"), cycleEnd: day("2026-12-31") };

  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    me.organizationId = o.organizationId;
    hr();
    vacation = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId, code: "VAC" } })).id;
    casual = (await prisma.leaveType.create({ data: { organizationId: o.organizationId, code: "CASUAL", name: "Casual leave", category: "OTHER", requiresBalance: false, sortOrder: 5 }, select: { id: true } })).id;
    await prisma.employeeLeaveBalance.create({ data: { employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: vacation, ...cycle, entitlement: 5, availableBalance: 5 } });
  });

  const link = async (balanceLink: "SHARED" | "ALSO_FROM" | "WHEN_USED_UP", own: number | null) => {
    await prisma.leaveType.update({ where: { id: casual }, data: { balanceLink, linkedLeaveTypeId: vacation, requiresBalance: own != null } });
    if (own != null) await prisma.employeeLeaveBalance.create({ data: { employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: casual, ...cycle, entitlement: own, availableBalance: own } });
  };
  const ask = async (startDate: string, endDate: string) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ mode: "onBehalf", employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: casual, startDate, endDate })) data.set(key, value);
    return create({ status: "idle", message: "" }, data).catch((error: Error) => ({ status: "sent" as const, message: error.message }));
  };
  const request = () => prisma.leaveRequest.findFirstOrThrow({ where: { employeeId: o.employee.ao1, leaveTypeId: casual }, orderBy: { createdAt: "desc" } });
  /** [reserved, taken, left] */
  const left = async (leaveTypeId: string) => {
    const row = await prisma.employeeLeaveBalance.findFirstOrThrow({ where: { employeeId: o.employee.ao1, leaveTypeId } });
    return [row.reserved, row.taken, row.availableBalance].map(Number);
  };
  const by = () => ({ actorUserId: o.user.adm, now: new Date() });
  const move = async (movement: "approve" | "release" | "cancelTaken") => prisma.$transaction(async (tx) => settle(tx, await tx.leaveRequest.findFirstOrThrow({ where: { employeeId: o.employee.ao1, leaveTypeId: casual }, orderBy: { createdAt: "desc" } }), { movement, ...by(), because: "tested" }));
  const approve = async () => {
    await move("approve");
    await prisma.leaveRequest.update({ where: { id: (await request()).id }, data: { status: "APPROVED" } });
  };
  const plan = async (to: string) => {
    const r = await request();
    return { r, v: await check({ employeeId: r.employeeId, contractId: r.contractId, leaveTypeId: r.leaveTypeId, startDate: r.startDate, endDate: day(to), skipNotice: true, requestId: r.id, givesBack: { leaveBalanceId: r.leaveBalanceId, quantity: quantities.balanceQuantity(r), vacationSliceQuantity: r.vacationSliceQuantity } }) };
  };
  const redate = async (to: string) => {
    const { r, v } = await plan(to);
    await prisma.$transaction((tx) => applyDates(tx, r, { ...v, extendedQuantity: null, extendedFrom: null, startDate: r.startDate, endDate: day(to) }, { ...by(), because: "changed", clearReturn: true }));
  };

  it("shared: every day comes from the other leave, and goes back to it", async () => {
    await link("SHARED", null);
    expect(await ask("2026-12-21", "2026-12-23")).toMatchObject({ status: "sent" });
    expect(await request()).toMatchObject({ leaveBalanceId: null, linkedLeaveTypeId: vacation, ownBalanceQuantity: null });
    expect(await left(vacation)).toEqual([3, 0, 2]);
    const refused = await ask("2026-12-28", "2026-12-30");
    expect(refused).toMatchObject({ status: "error", message: "Casual leave takes days from Vacation, which has 2 days left." });
    await approve();
    expect(await left(vacation)).toEqual([0, 3, 2]);
    // The ledger says it under vacation, and names the request, not the leave.
    const rows = await prisma.leaveBalanceTransaction.findMany({ where: { employeeId: o.employee.ao1 }, orderBy: { createdAt: "asc" } });
    expect(rows.map((row) => [row.leaveTypeId, Number(row.quantity), row.description])).toEqual([[vacation, 3, `Days reserved for leave request ${(await request()).requestNumber}.`], [vacation, 3, `Days taken for leave request ${(await request()).requestNumber}.`]]);
    expect((await usage(o.employee.ao1, o.contract.ao1)).filter((event) => event.leaveTypeCode === "VAC")).toMatchObject([{ quantity: 3 }]);

    // Its own days count as free again when its dates change, and no further.
    await expect(plan("2026-12-29")).rejects.toThrow("which has 5 days left");
    await redate("2026-12-22");
    expect(await left(vacation)).toEqual([0, 2, 3]);
    expect(quantities.daysHeld(await request()).toString()).toBe("2");
    await move("cancelTaken");
    expect(await left(vacation)).toEqual([0, 0, 5]);
  });

  it("also from: each day comes off both, once", async () => {
    await link("ALSO_FROM", 3);
    expect(await ask("2026-12-21", "2026-12-22")).toMatchObject({ status: "sent" });
    expect([await left(casual), await left(vacation)]).toEqual([[2, 0, 1], [2, 0, 3]]);
    expect(quantities.daysHeld(await request()).toString()).toBe("2");
    expect((await ask("2026-12-28", "2026-12-29")).message).toBe("The requested leave exceeds the available balance of 1 days.");
    await move("release");
    expect([await left(casual), await left(vacation)]).toEqual([[0, 0, 3], [0, 0, 5]]);
  });

  it("when used up: its own days first, then the other leave's, and the other's go back first", async () => {
    await link("WHEN_USED_UP", 2);
    expect(await ask("2026-12-21", "2026-12-24")).toMatchObject({ status: "sent" });
    expect(await request()).toMatchObject({ linkedLeaveTypeId: vacation });
    expect([await left(casual), await left(vacation)]).toEqual([[2, 0, 0], [2, 0, 3]]);
    await approve();
    expect([await left(casual), await left(vacation)]).toEqual([[0, 2, 0], [0, 2, 3]]);
    expect(quantities.daysHeld(await request()).toString()).toBe("4");
    await redate("2026-12-23");
    expect([await left(casual), await left(vacation)]).toEqual([[0, 2, 0], [0, 1, 4]]);
    await redate("2026-12-21");
    expect([await left(casual), await left(vacation)]).toEqual([[0, 1, 1], [0, 0, 5]]);
    expect(await request()).toMatchObject({ linkedLeaveTypeId: null, vacationSliceQuantity: null, ownBalanceQuantity: null });
    await redate("2026-12-24");
    await move("cancelTaken");
    expect([await left(casual), await left(vacation)]).toEqual([[0, 0, 2], [0, 0, 5]]);
  });

  it("when used up, with none of its own left: nothing touches its own balance", async () => {
    await link("WHEN_USED_UP", 0);
    expect(await ask("2026-12-21", "2026-12-22")).toMatchObject({ status: "sent" });
    expect(await request()).toMatchObject({ leaveBalanceId: null });
    await approve();
    expect([await left(casual), await left(vacation)]).toEqual([[0, 0, 0], [0, 2, 3]]);
    await move("cancelTaken");
    expect([await left(casual), await left(vacation)]).toEqual([[0, 0, 0], [0, 0, 5]]);
  });

  it("an agreed change of dates is refused when the other leave has run out since", async () => {
    await link("SHARED", null);
    await ask("2026-12-21", "2026-12-22");
    await approve();
    const { r, v } = await plan("2026-12-24");
    const row = await prisma.leaveChangeRequest.create({ data: { organizationId: o.organizationId, leaveRequestId: r.id, kind: "DATES", requestedByUserId: o.user.ao1, before: { startDate: r.startDate.toISOString(), endDate: r.endDate.toISOString(), quantity: "2", status: "APPROVED" }, newStartDate: r.startDate, newEndDate: day("2026-12-24"), newQuantity: 4, plan: { requestType: "leave.other", leaveBalanceId: null, vacationSliceQuantity: "4", vacationLeaveBalanceId: v.vacationLeaveBalanceId, linkedLeaveTypeId: v.linkedLeaveTypeId, ownBalanceQuantity: null, days: [] } } });
    const last = () => prisma.$transaction(async (tx) => change.beforeFinal!(tx, row.id, (await change.load(tx, row.id))!));
    expect(await last()).toBeNull();
    await prisma.employeeLeaveBalance.updateMany({ where: { employeeId: o.employee.ao1, leaveTypeId: vacation }, data: { availableBalance: 1 } });
    expect(await last()).toBe("Only 3 days of Vacation are left for these dates.");
  });

  it("the form shows the same figures the server takes", async () => {
    await link("WHEN_USED_UP", 1);
    const data = (await formData({ employeeId: o.employee.ao1, actingUserId: o.user.adm, organizationId: o.organizationId, mode: "self" }))!;
    const row = data.balances.find((balance) => balance.leaveTypeId === casual)!;
    expect(row.link).toMatchObject({ mode: "WHEN_USED_UP", leaveTypeName: "Vacation", available: "5" });
    expect(forecast(data, row.id, "2026-12-21", "2026-12-23")).toMatchObject({ workingDays: 3, linkPreview: { own: 1, linked: 2, linkedAfter: 3 }, balanceForecast: { available: 6, after: 3, shortfall: false } });
  });

  it("calendar days: weekends count, on the form and on the request", async () => {
    await prisma.leaveType.update({ where: { id: casual }, data: { countsCalendarDays: true } });
    expect(await ask("2026-12-18", "2026-12-21")).toMatchObject({ status: "sent" });
    expect(Number((await request()).requestedQuantity)).toBe(4);
    const data = (await formData({ employeeId: o.employee.ao1, actingUserId: o.user.adm, organizationId: o.organizationId, mode: "self" }))!;
    expect(forecast(data, `type:${casual}`, "2026-12-18", "2026-12-21").workingDays).toBe(4);
  });

  it("the settings refuse a link that can't work, and protect leave others take days from", async () => {
    const save = async (id: string, values: Record<string, string>) => {
      const row = await prisma.leaveType.findUniqueOrThrow({ where: { id } });
      const data = new FormData();
      for (const [key, value] of Object.entries({ id, code: row.code, name: row.name, category: row.category, isActive: "on", ...values })) data.set(key, value);
      return types.updateLeaveType({ status: "idle", message: "" }, data).catch((error: Error) => ({ status: "saved" as const, message: error.message }));
    };
    expect(await save(casual, { balanceLink: "SHARED" })).toMatchObject({ status: "error", message: "Choose the leave its days come from." });
    expect(await save(casual, { balanceLink: "ALSO_FROM", linkedLeaveTypeId: vacation })).toMatchObject({ status: "error", message: expect.stringContaining("Tick") });
    expect(await save(casual, { balanceLink: "SHARED", linkedLeaveTypeId: "someone-elses" })).toMatchObject({ status: "error" });
    expect(await save(casual, { balanceLink: "SHARED", linkedLeaveTypeId: vacation, dayCount: "CALENDAR" })).toMatchObject({ status: "saved" });
    expect(await prisma.leaveType.findUniqueOrThrow({ where: { id: casual } })).toMatchObject({ balanceLink: "SHARED", linkedLeaveTypeId: vacation, countsCalendarDays: true });
    // Vacation without its balance would leave casual leave nothing to take.
    expect(await save(vacation, {})).toMatchObject({ status: "error", message: expect.stringContaining("Casual leave takes days from this leave") });
    // Choosing "No" clears the other leave too.
    expect(await save(casual, { balanceLink: "", linkedLeaveTypeId: vacation })).toMatchObject({ status: "saved" });
    expect(await prisma.leaveType.findUniqueOrThrow({ where: { id: casual } })).toMatchObject({ balanceLink: null, linkedLeaveTypeId: null });
  });
});
