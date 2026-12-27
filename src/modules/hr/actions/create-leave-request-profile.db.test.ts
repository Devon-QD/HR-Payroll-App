/**
 * The leave form's own action, for someone under an employment profile,
 * against a THROW-AWAY database (HR_TEST_DATABASE_URL, migrations applied).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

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
vi.mock("@/src/modules/hr/data/leave-on-behalf-scope", () => ({ getLeaveOnBehalfScope: async () => ({ kind: "all" }) }));

const url = process.env.HR_TEST_DATABASE_URL;

describe.skipIf(!url)("asking for leave under an employment profile (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let create: typeof import("./create-leave-request").createLeaveRequest;
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let vacation: string;
  let sick: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    create = (await import("./create-leave-request")).createLeaveRequest;
  });
  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    Object.assign(signedIn, { organizationId: o.organizationId, userId: o.user.adm });
    vacation = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } })).id;
    sick = (await prisma.leaveType.create({ data: { organizationId: o.organizationId, code: "SICK", name: "Sick leave", category: "SICK", requiresBalance: false } })).id;
    await prisma.employmentProfile.create({
      data: {
        organizationId: o.organizationId,
        name: "Officers",
        versions: { create: { version: 1, status: "ACTIVATED", effectiveFrom: day("2026-01-01"), leave: { create: [{ leaveTypeId: vacation, isOffered: true, displayName: "Annual leave" }] } } },
        assignments: { create: { employeeId: o.employee.ao1, startsOn: day("2026-01-01") } },
      },
    });
    for (const who of ["ao1", "ao2"] as const) {
      await prisma.employeeLeaveBalance.create({ data: { employeeId: o.employee[who], contractId: o.contract[who], leaveTypeId: vacation, cycleStart: day("2026-01-01"), cycleEnd: day("2026-12-31"), entitlement: 20, availableBalance: 20 } });
    }
  });

  const ask = (who: "ao1" | "ao2", leaveTypeId: string, extra: Record<string, string> = {}) => {
    const data = new FormData();
    const values = { mode: "onBehalf", employeeId: o.employee[who], contractId: o.contract[who], leaveTypeId, startDate: "2026-12-07", endDate: "2026-12-08", ...extra };
    for (const [key, value] of Object.entries(values)) data.set(key, value);
    return create({ status: "idle", message: "" }, data).catch((error: Error) => ({ status: "sent" as const, message: error.message, fieldErrors: undefined }));
  };
  const requests = (who: "ao1" | "ao2") => prisma.leaveRequest.findMany({ where: { employeeId: o.employee[who] } });

  it("refuses leave the profile doesn't offer, and saves nothing", async () => {
    const result = await ask("ao1", sick);
    expect(result).toMatchObject({ status: "error", message: expect.stringContaining("Officers") });
    expect(result.fieldErrors?.leaveTypeId).toBeTruthy();
    expect(await requests("ao1")).toHaveLength(0);
  });

  it("keeps the profile's name on the request and takes the same balance", async () => {
    expect((await ask("ao1", vacation, { historicalRecord: "on" })).status).toBe("sent");
    expect(await requests("ao1")).toMatchObject([{ leaveTypeId: vacation, leaveTypeLabel: "Annual leave", status: "APPROVED" }]);
    expect(await o.balance("ao1")).toEqual({ reserved: 0, taken: 2, available: 18 });
    // Same leave for someone without a profile: same sums, no label.
    expect((await ask("ao2", vacation, { historicalRecord: "on" })).status).toBe("sent");
    expect(await requests("ao2")).toMatchObject([{ leaveTypeLabel: null }]);
    expect(await o.balance("ao2")).toEqual({ reserved: 0, taken: 2, available: 18 });
  });

  it("the form lists only the profile's leave, except for a correction or HR recording the past", async () => {
    await prisma.employeeLeaveBalance.create({ data: { employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: sick, cycleStart: day("2026-01-01"), cycleEnd: day("2026-12-31"), entitlement: 14, availableBalance: 14 } });
    const { getNewLeaveRequestData } = await import("@/src/modules/hr/data/get-new-leave-request-data");
    const names = async (extra: object = {}) =>
      (await getNewLeaveRequestData({ employeeId: o.employee.ao1, actingUserId: o.user.adm, organizationId: o.organizationId, mode: "self", ...extra }))!.balances.map((balance) => balance.leaveTypeName);
    expect(await names()).toEqual(["Annual leave"]);
    expect(await names({ keepLeaveTypeId: sick })).toEqual(["Annual leave", "Sick leave"]);
    expect(await names({ mode: "onBehalf", includeNotOffered: true })).toEqual(["Annual leave", "Sick leave"]);
  });

  it("still lets HR record past approved leave the profile doesn't offer", async () => {
    expect((await ask("ao1", sick, { historicalRecord: "on" })).status).toBe("sent");
    expect(await requests("ao1")).toMatchObject([{ leaveTypeId: sick, leaveTypeLabel: null }]);
  });

  it("a returned request can be corrected for the same leave, not swapped for another left out", async () => {
    const returned = await prisma.leaveRequest.create({ data: { organizationId: o.organizationId, employeeId: o.employee.ao1, contractId: o.contract.ao1, leaveTypeId: sick, requestNumber: `R-${o.code}`, startDate: day("2026-12-07"), endDate: day("2026-12-08"), requestedQuantity: 2, status: "RETURNED" } });
    expect((await ask("ao1", sick, { resubmitOfLeaveRequestId: returned.id })).message).not.toContain("Officers");
    const other = await prisma.leaveType.create({ data: { organizationId: o.organizationId, code: "OTH", name: "Other", category: "OTHER", requiresBalance: false } });
    expect((await ask("ao1", other.id, { resubmitOfLeaveRequestId: returned.id })).message).toContain("Officers");
  });
});
