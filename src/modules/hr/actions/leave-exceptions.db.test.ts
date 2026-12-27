/** Exceptions, the second check and private injury reports against a THROW-AWAY database (HR_TEST_DATABASE_URL; never staging). */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const signedIn = vi.hoisted(() => ({ organizationId: "", userId: "", allowed: true }));
const notices = vi.hoisted(() => ({ sent: [] as { title: string; message: string; recipients: { userId?: string | null }[] }[] }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/lib/today", async (original) => ({ ...(await original<object>()), todayIsoDate: () => "2026-12-14" }));
vi.mock("@/src/modules/admin/data/record-deletion", async (original) => ({ ...(await original<object>()), assertSessionRecordDeletionAllowed: async () => ({ ok: true }) }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({
  getSessionOrganizationId: async () => signedIn.organizationId,
  requireSessionOrganizationId: async () => signedIn.organizationId,
}));
vi.mock("@/src/modules/auth/data/get-current-user", () => ({ getCurrentUser: async () => ({ id: signedIn.userId, organizationId: signedIn.organizationId }) }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({
  requireActor: async () => (signedIn.allowed ? { ok: true, actor: { userId: signedIn.userId } } : { ok: false, message: "You don't have permission to do that." }),
}));
vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({
  createSystemNotification: async (input: (typeof notices.sent)[number]) => void notices.sent.push(input),
}));

const url = process.env.HR_TEST_DATABASE_URL;
const idle = { status: "idle", message: "" } as const;
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

describe.skipIf(!url)("leave exceptions and checks (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let overrides: typeof import("./manage-leave-override");
  let profiles: typeof import("./manage-employment-profiles");
  let checks: typeof import("./manage-policy-checks");
  let injury: typeof import("./decide-work-injury");
  let seen: typeof import("@/src/modules/hr/data/work-injury");
  let rules: typeof import("@/src/modules/hr/data/get-leave-rules");
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let vacation: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    overrides = await import("./manage-leave-override");
    profiles = await import("./manage-employment-profiles");
    checks = await import("./manage-policy-checks");
    injury = await import("./decide-work-injury");
    seen = await import("@/src/modules/hr/data/work-injury");
    rules = await import("@/src/modules/hr/data/get-leave-rules");
  });
  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    Object.assign(signedIn, { organizationId: o.organizationId, userId: o.user.adm, allowed: true });
    notices.sent.length = 0;
    vacation = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } })).id;
  });
  const record = (values: Record<string, string>) =>
    overrides.recordLeaveOverride(idle, form({ employeeId: o.employee.ao1, reason: "Agreed with the board", authority: "Board minute 12", authorisedByUserId: o.user.gm, ...values }));
  const count = () => prisma.leaveOverride.count({ where: { organizationId: o.organizationId } });

  it("adds days once, on the ledger, and takes them back when deleted", async () => {
    await o.leave("ao1");
    const before = await o.balance("ao1");
    const balance = await prisma.employeeLeaveBalance.findFirstOrThrow({ where: { employeeId: o.employee.ao1 } });
    expect(await record({ kind: "EXTRA_DAYS", toBalanceId: balance.id, quantity: "3" })).toMatchObject({ status: "success" });
    expect(await o.balance("ao1")).toEqual({ ...before, available: before.available + 3 });
    const row = await prisma.leaveOverride.findFirstOrThrow({ where: { organizationId: o.organizationId } });
    expect(row).toMatchObject({ kind: "EXTRA_DAYS", authorisedByUserId: o.user.gm, recordedByUserId: o.user.adm });
    expect(await prisma.leaveBalanceTransaction.count({ where: { referenceId: row.id } })).toBe(1);
    expect((await overrides.deleteLeaveOverride(idle, form({ overrideId: row.id }))).status).toBe("success");
    expect(await o.balance("ao1")).toEqual(before);
  });

  it("refuses an exception for yourself, one you authorise for yourself, and one without permission", async () => {
    const offer = { kind: "OFFER_LEAVE", leaveTypeId: vacation, effectiveFrom: "2027-01-01" };
    expect((await record({ ...offer, employeeId: o.employee.adm })).message).toContain("for yourself");
    expect((await record({ ...offer, authorisedByUserId: o.user.ao1 })).fieldErrors?.authorisedByUserId).toBeTruthy();
    expect((await record({ ...offer, authorisedByUserId: "" })).fieldErrors?.authorisedByUserId).toBeTruthy();
    const other = await makeDbOrg(prisma);
    expect((await record({ ...offer, authorisedByUserId: other.user.gm })).fieldErrors?.authorisedByUserId).toBeTruthy();
    expect((await record({ ...offer, employeeId: other.employee.ao1 })).status).toBe("error");
    signedIn.allowed = false;
    expect((await record(offer)).status).toBe("error");
    expect(await count()).toBe(0);
  });

  it("keeps dated exceptions apart, and a waiver covers only its own days", async () => {
    const waive = (effectiveFrom: string, effectiveTo: string) => record({ kind: "WAIVE_WAITING_PERIOD", contractId: o.contract.ao1, leaveTypeId: vacation, effectiveFrom, effectiveTo });
    expect((await waive("2027-02-01", "2027-01-01")).fieldErrors?.effectiveTo).toBeTruthy();
    expect((await waive("2027-01-01", "2027-01-31")).status).toBe("success");
    expect((await waive("2027-01-15", "2027-02-15")).status).toBe("error");
    expect((await waive("2027-02-01", "2027-02-28")).status).toBe("success");
    const on = async (iso: string) => (await rules.getWaivedWaitingPeriodLeaveTypeIds(o.contract.ao1, prisma, day(iso))).has(vacation);
    expect([await on("2026-12-31"), await on("2027-01-31"), await on("2027-02-28"), await on("2027-03-01")]).toEqual([false, true, true, false]);
  });

  const second = async () => {
    const role = await prisma.userRole.findFirstOrThrow({ where: { userId: o.user.adm } });
    await prisma.userRole.create({ data: { userId: o.user.fin, roleId: role.roleId } });
  };
  const switchOn = () => prisma.domainSetting.create({ data: { organizationId: o.organizationId, moduleKey: "hr", settingCode: "leave.rules", name: "Leave rules", dataType: "JSON", value: { secondCheck: true } } });
  const draft = async () => {
    const made = await profiles.createEmploymentProfile(idle, form({ name: "Officers" }));
    expect(made.status).toBe("success");
    return prisma.employmentProfileVersion.findFirstOrThrow({ where: { profileId: made.profileId! } });
  };
  const activate = (versionId: string) => profiles.activateEmploymentProfileVersion(idle, form({ versionId, effectiveFrom: "2027-01-04", reviewed: "on" }));
  const send = (versionId: string) => checks.sendPolicyVersionForCheck(idle, form({ kind: "EMPLOYMENT_PROFILE", versionId }));
  const decide = (versionId: string, decision: string, note = "") => checks.decidePolicyVersionCheck(idle, form({ kind: "EMPLOYMENT_PROFILE", versionId, decision, note }));

  it("asks for no second check until it is switched on", async () => {
    expect((await activate((await draft()).id)).status).toBe("success");
  });

  it("needs someone else's approval of the draft exactly as it stands", async () => {
    await switchOn();
    const version = await draft();
    expect((await activate(version.id)).message).toContain("check this draft");
    expect((await send(version.id)).message).toContain("Nobody else can check it");
    await second();
    expect((await send(version.id)).status).toBe("success");
    expect(notices.sent.at(-1)!.recipients.map((row) => row.userId)).toEqual([o.user.fin]);
    expect((await decide(version.id, "APPROVE")).message).toContain("someone else has to check it");
    expect((await activate(version.id)).message).toContain("waiting");

    signedIn.userId = o.user.fin;
    expect((await decide(version.id, "SEND_BACK")).status).toBe("error");
    expect((await decide(version.id, "APPROVE")).status).toBe("success");

    // A change after the approval needs a new check, and its author can't give it.
    signedIn.userId = o.user.adm;
    const leave = JSON.stringify([{ leaveTypeId: vacation, isOffered: true, displayName: "Annual leave", helpText: null }]);
    expect((await profiles.saveEmploymentProfileDraft(idle, form({ versionId: version.id, leave }))).status).toBe("success");
    expect((await activate(version.id)).message).toContain("changed after");
    expect((await send(version.id)).status).toBe("success");
    signedIn.userId = o.user.fin;
    expect((await decide(version.id, "APPROVE")).status).toBe("success");
    signedIn.userId = o.user.adm;
    expect((await activate(version.id)).status).toBe("success");
  });

  it("copies a profile as a draft with nobody under it", async () => {
    const version = await draft();
    const amounts = JSON.stringify([]);
    const leave = JSON.stringify([{ leaveTypeId: vacation, isOffered: true, displayName: "Annual leave", helpText: null }]);
    await profiles.saveEmploymentProfileDraft(idle, form({ versionId: version.id, leave, amounts }));
    const copy = (name: string) => profiles.copyEmploymentProfile(idle, form({ profileId: version.profileId, name }));
    expect((await copy("officers")).message).toContain("already a profile");
    const made = await copy("Senior officers");
    expect(made.status).toBe("success");
    const row = await prisma.employmentProfile.findUniqueOrThrow({ where: { id: made.profileId! }, include: { versions: { include: { leave: true } }, assignments: true } });
    expect(row).toMatchObject({ assignments: [], versions: [{ version: 1, status: "DRAFT", effectiveFrom: null, leave: [{ leaveTypeId: vacation, displayName: "Annual leave" }] }] });
    const other = await makeDbOrg(prisma);
    signedIn.organizationId = other.organizationId;
    expect((await copy("Taken from elsewhere")).status).toBe("error");
  });

  it("shows an injury report to the person and HR only, and the words only with the medical permission", async () => {
    const request = await o.leave("ao1");
    await prisma.leaveInjuryReport.create({ data: { leaveRequestId: request.id, details: "Fell on the stairs", reportedByUserId: o.user.ao1 } });
    const view = (who: "ao1" | "sup" | "adm", permissions: string[] = []) => seen.getWorkInjury({ userId: o.user[who], employeeId: o.employee[who], permissions }, o.organizationId, request.id);
    expect(await view("sup")).toBeNull();
    expect(await view("ao1")).toMatchObject({ details: "Fell on the stairs", mayDecide: false });
    expect(await view("adm", ["leave.manage"])).toMatchObject({ details: null, detailsHidden: true, mayDecide: true });
    expect(await view("adm", ["leave.manage", "leave.medical.view"])).toMatchObject({ details: "Fell on the stairs" });
    expect(await view("ao1", ["leave.manage"])).toMatchObject({ mayDecide: false });

    const before = { request: await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } }), balance: await o.balance("ao1") };
    const answer = (status: string, note = "Seen by the safety officer") => injury.decideWorkInjury(idle, form({ leaveRequestId: request.id, status, note }));
    signedIn.userId = o.user.ao1;
    expect((await answer("CONFIRMED")).message).toContain("your own report");
    signedIn.userId = o.user.adm;
    expect((await answer("CONFIRMED", "")).status).toBe("error");
    expect((await answer("CONFIRMED")).status).toBe("success");
    expect({ request: await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } }), balance: await o.balance("ao1") }).toEqual(before);
    const trail = await prisma.auditEvent.findMany({ where: { entityType: "LeaveInjuryReport", organizationId: o.organizationId } });
    expect(JSON.stringify(trail)).not.toMatch(/stairs|safety officer|injury report/i);
  });
});
