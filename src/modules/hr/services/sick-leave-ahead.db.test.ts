/** Sick leave is entered once the day has passed: every path, against a THROW-AWAY database (HR_TEST_DATABASE_URL). */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg, NOW } from "@/src/modules/governance/services/db-fixture";

const signedIn = vi.hoisted(() => ({ organizationId: "", userId: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({
  requireActor: async () => ({ ok: true, actor: { userId: signedIn.userId, employeeId: null, can: () => true } }),
}));
vi.mock("@/src/modules/auth/data/get-current-user", () => ({
  requireCurrentUser: async () => ({ id: signedIn.userId, organizationId: signedIn.organizationId, firstName: "Alicia", lastName: "Thompson" }),
}));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({ getSessionOrganizationId: async () => signedIn.organizationId }));
vi.mock("@/src/modules/hr/data/leave-on-behalf-scope", () => ({ getLeaveOnBehalfScope: async () => ({ kind: "all" }) }));

const url = process.env.HR_TEST_DATABASE_URL;
const TOO_EARLY = "after the day has passed";

// The clock stays on Monday 14 December 2026.
describe.skipIf(!url)("sick leave before the day has passed (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let sick: string;
  let vacation: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    prisma = (await import("@/lib/prisma")).prisma;
  });
  afterAll(() => {
    vi.useRealTimers();
  });
  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    Object.assign(signedIn, { organizationId: o.organizationId, userId: o.user.adm });
    vacation = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } })).id;
    await prisma.leaveType.update({ where: { id: vacation }, data: { requiresBalance: false } });
    sick = (await prisma.leaveType.create({ data: { organizationId: o.organizationId, code: "SICK", name: "Sick leave", category: "SICK", requiresBalance: false } })).id;
  });

  /** What the leave form answers; "" when the dates themselves are accepted. */
  async function send(startDate: string, endDate: string, leaveTypeId = sick) {
    const { createLeaveRequest } = await import("@/src/modules/hr/actions/create-leave-request");
    const data = new FormData();
    for (const [key, value] of Object.entries({ mode: "onBehalf", employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId, startDate, endDate })) data.set(key, value);
    return createLeaveRequest({ status: "idle", message: "" }, data).then((state) => state.message, (error: Error) => error.message);
  }
  async function check(startDate: string, endDate: string, approved?: { startDate: Date; endDate: Date }) {
    const { validateContractLeaveRequest } = await import("./validate-contract-leave-request");
    return validateContractLeaveRequest({ employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: sick, startDate: day(startDate), endDate: day(endDate), approved });
  }
  async function choose(sickLeaveEntry: string) {
    const { saveLeaveRules } = await import("@/src/modules/hr/actions/save-leave-rules");
    const data = new FormData();
    data.set("section", "sick");
    data.set("sickLeaveEntry", sickLeaveEntry);
    return saveLeaveRules({ status: "idle", message: "" }, data);
  }

  it("the form refuses tomorrow, today, and a run that ends today, and saves nothing", async () => {
    expect(await send("2026-12-15", "2026-12-15")).toContain(TOO_EARLY);
    expect(await send("2026-12-14", "2026-12-14")).toContain(TOO_EARLY);
    expect(await send("2026-12-10", "2026-12-14")).toContain(TOO_EARLY);
    expect(await prisma.leaveRequest.count({ where: { employeeId: o.employee.ao1 } })).toBe(0);
  });

  it("days that have passed are accepted, and other leave can still be ahead", async () => {
    expect(await send("2026-12-10", "2026-12-11")).not.toContain(TOO_EARLY);
    expect(Number((await check("2026-12-10", "2026-12-11")).requestedQuantity)).toBe(2);
    expect(await send("2026-12-21", "2026-12-22", vacation)).not.toContain(TOO_EARLY);
  });

  it("sick leave already entered ahead can be made shorter, not longer", async () => {
    const approved = { startDate: day("2026-12-14"), endDate: day("2026-12-18") };
    expect(Number((await check("2026-12-14", "2026-12-16", approved)).requestedQuantity)).toBe(3);
    await expect(check("2026-12-14", "2026-12-21", approved)).rejects.toThrow(TOO_EARLY);
  });

  it("the day is the organisation's own: 9 PM in Trinidad is still today", async () => {
    vi.setSystemTime(new Date("2026-12-15T01:00:00.000Z"));
    try {
      await expect(check("2026-12-14", "2026-12-14")).rejects.toThrow(TOO_EARLY);
    } finally {
      vi.setSystemTime(NOW);
    }
  });

  it("follows the choice saved on Leave rules, and leaves the other rules alone", async () => {
    await prisma.domainSetting.create({ data: { organizationId: o.organizationId, settingCode: "leave.rules", name: "Leave rules", moduleKey: "leave", dataType: "JSON", value: { shortNotice: "WITH_REASON", absenceGapDays: 5 } } });
    expect(await choose("SOMETIMES")).toMatchObject({ status: "error" });
    expect(await choose("FROM_DAY")).toMatchObject({ status: "success" });
    expect((await prisma.domainSetting.findFirstOrThrow({ where: { organizationId: o.organizationId, settingCode: "leave.rules" } })).value).toMatchObject({ sickLeaveEntry: "FROM_DAY", shortNotice: "WITH_REASON", absenceGapDays: 5 });
    expect(Number((await check("2026-12-14", "2026-12-14")).requestedQuantity)).toBe(1);
    await expect(check("2026-12-15", "2026-12-15")).rejects.toThrow("days ahead");
    expect(await choose("ANY_TIME")).toMatchObject({ status: "success" });
    expect(Number((await check("2026-12-15", "2026-12-15")).requestedQuantity)).toBe(1);
  });
});
