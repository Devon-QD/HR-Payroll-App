/**
 * Employment profiles against a THROW-AWAY database (HR_TEST_DATABASE_URL,
 * migrations applied; never staging).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { day, makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const signedIn = vi.hoisted(() => ({ organizationId: "", userId: "", allowed: true }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({ getSessionOrganizationId: async () => signedIn.organizationId }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({
  requireActor: async () => (signedIn.allowed ? { ok: true, actor: { userId: signedIn.userId } } : { ok: false, message: "You don't have permission to do that." }),
}));
vi.mock("@/src/lib/today", async (original) => ({ ...(await original<object>()), todayIsoDate: () => "2027-01-04" }));

const url = process.env.HR_TEST_DATABASE_URL;
const idle = { status: "idle", message: "" } as const;
const form = (values: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) for (const item of Array.isArray(value) ? value : [value]) data.append(key, item);
  return data;
};

describe.skipIf(!url)("employment profiles (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let actions: typeof import("./manage-employment-profiles");
  let terms: typeof import("@/src/modules/hr/data/get-leave-terms");
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let vacation: string;
  let sick: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    actions = await import("./manage-employment-profiles");
    terms = await import("@/src/modules/hr/data/get-leave-terms");
  });
  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    Object.assign(signedIn, { organizationId: o.organizationId, userId: o.user.adm, allowed: true });
    vacation = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } })).id;
    sick = (await prisma.leaveType.create({ data: { organizationId: o.organizationId, code: "SICK", name: "Sick leave", category: "SICK" } })).id;
  });

  /** A profile offering vacation only, under its own name, activated from a day. */
  async function profile(name: string, displayName: string, from = "2027-01-04") {
    const made = await actions.createEmploymentProfile(idle, form({ name }));
    expect(made.status).toBe("success");
    const draft = await prisma.employmentProfileVersion.findFirstOrThrow({ where: { profileId: made.profileId! } });
    expect(await actions.saveEmploymentProfileDraft(idle, form({ versionId: draft.id, leave: JSON.stringify([{ leaveTypeId: vacation, isOffered: true, displayName }, { leaveTypeId: sick, isOffered: false }]) }))).toMatchObject({ status: "success" });
    expect(await actions.activateEmploymentProfileVersion(idle, form({ versionId: draft.id, effectiveFrom: from, reviewed: "on" }))).toMatchObject({ status: "success" });
    return { id: made.profileId!, versionId: draft.id };
  }
  const assign = (profileId: string, who: string[], startsOn: string) => actions.assignEmploymentProfile(idle, form({ profileId, employeeId: who, startsOn, reason: "Signed terms", reviewed: "on" }));
  const spans = async (employeeId: string) =>
    (await prisma.employeeProfileAssignment.findMany({ where: { employeeId }, orderBy: { startsOn: "asc" } })).map((row) => [row.profileId, row.startsOn.toISOString().slice(0, 10), row.endsOn?.toISOString().slice(0, 10) ?? null]);

  it("changes nothing for people without a profile; refuses leave outside the terms for those with one", async () => {
    const p = await profile("Officers", "Annual leave");
    expect((await assign(p.id, [o.employee.ao1], "2027-01-04")).status).toBe("success");
    const ask = (employeeId: string, leaveTypeId: string, on: string) => terms.checkLeaveOffered({ employeeId, leaveTypeId, startDate: day(on) });
    expect(await ask(o.employee.ao1, vacation, "2027-02-01")).toEqual({ offered: true, label: "Annual leave" });
    expect(await ask(o.employee.ao1, sick, "2027-02-01")).toMatchObject({ offered: false });
    expect(await ask(o.employee.ao1, sick, "2027-01-03")).toEqual({ offered: true, label: null });
    expect(await ask(o.employee.ao2, sick, "2027-02-01")).toEqual({ offered: true, label: null });
  });

  it("balances, requests and ledger are untouched by a profile", async () => {
    const request = await o.leave("ao1");
    const before = await o.balance("ao1");
    const p = await profile("Officers", "Annual leave");
    await assign(p.id, [o.employee.ao1], "2027-01-04");
    expect(await o.balance("ao1")).toEqual(before);
    expect(await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ status: "PENDING_APPROVAL", leaveTypeId: vacation, leaveTypeLabel: null });
  });

  it("moving someone ends the old profile the day before; cancelling carries it on", async () => {
    const a = await profile("Officers", "Annual leave");
    const b = await profile("Contract", "Vacation leave");
    await assign(a.id, [o.employee.ao1], "2027-01-04");
    expect((await assign(b.id, [o.employee.ao1], "2027-03-01")).status).toBe("success");
    expect(await spans(o.employee.ao1)).toEqual([[a.id, "2027-01-04", "2027-02-28"], [b.id, "2027-03-01", null]]);
    // Ending the first past the change is refused in words.
    const first = await prisma.employeeProfileAssignment.findFirstOrThrow({ where: { profileId: a.id } });
    expect(await actions.endEmploymentProfileAssignment(idle, form({ assignmentId: first.id, endsOn: "2027-03-31" }))).toMatchObject({ status: "error", message: expect.stringContaining("Contract") });
    const later = await prisma.employeeProfileAssignment.findFirstOrThrow({ where: { profileId: b.id } });
    expect((await actions.endEmploymentProfileAssignment(idle, form({ assignmentId: later.id }))).message).toContain("Officers");
    expect(await spans(o.employee.ao1)).toEqual([[a.id, "2027-01-04", null]]);
  });

  it("a group is all or nothing", async () => {
    const a = await profile("Officers", "Annual leave");
    await assign(a.id, [o.employee.ao2], "2027-02-01");
    expect(await assign(a.id, [o.employee.ao1, o.employee.ao2], "2027-01-10")).toMatchObject({ status: "error", message: expect.stringContaining("Nobody was changed") });
    expect(await spans(o.employee.ao1)).toEqual([]);
  });

  it("the database itself refuses two profiles on one day, also when saved at once", async () => {
    const a = await profile("Officers", "Annual leave");
    const b = await profile("Contract", "Vacation leave");
    const direct = (profileId: string) => prisma.employeeProfileAssignment.create({ data: { employeeId: o.employee.ao1, profileId, startsOn: day("2027-01-04") } });
    const both = await Promise.allSettled([direct(a.id), direct(b.id)]);
    expect(both.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await spans(o.employee.ao1)).toHaveLength(1);
    const two = await Promise.all([assign(a.id, [o.employee.ao2], "2027-01-05"), assign(b.id, [o.employee.ao2], "2027-01-05")]);
    expect(two.map((result) => result.status).sort()).toEqual(["error", "success"]);
  });

  it("an activated version is never edited, and dates must move forward", async () => {
    const a = await profile("Officers", "Annual leave");
    expect(await actions.saveEmploymentProfileDraft(idle, form({ versionId: a.versionId, leave: "[]" }))).toMatchObject({ status: "error" });
    expect((await actions.newEmploymentProfileDraft(idle, form({ profileId: a.id }))).status).toBe("success");
    expect((await actions.newEmploymentProfileDraft(idle, form({ profileId: a.id }))).message).toContain("already a draft");
    const draft = await prisma.employmentProfileVersion.findFirstOrThrow({ where: { profileId: a.id, status: "DRAFT" }, include: { leave: true } });
    expect(draft.leave.find((row) => row.leaveTypeId === vacation)?.displayName).toBe("Annual leave");
    const activate = (effectiveFrom: string) => actions.activateEmploymentProfileVersion(idle, form({ versionId: draft.id, effectiveFrom, reviewed: "on" }));
    expect((await activate("2027-01-03")).message).toContain("not in the past");
    expect((await activate("2027-01-04")).message).toContain("must start after");
    expect((await activate("2027-02-30")).message).toContain("Choose the day");
    expect((await activate("2027-05-01")).status).toBe("success");
  });

  it("needs a version in force on the first day, and can't be archived while in use", async () => {
    const a = await profile("Officers", "Annual leave", "2027-04-01");
    expect((await assign(a.id, [o.employee.ao1], "2027-03-01")).message).toContain("no version in force");
    await assign(a.id, [o.employee.ao1], "2027-04-01");
    expect((await actions.updateEmploymentProfile(idle, form({ profileId: a.id, name: "Officers", isArchived: "on" }))).message).toContain("1 person is");
    expect((await actions.deleteEmploymentProfile(idle, form({ profileId: a.id }))).status).toBe("error");
  });

  it("refuses people without permission, and another organisation's profile, person or leave type", async () => {
    const a = await profile("Officers", "Annual leave");
    const other = await makeDbOrg(prisma);
    expect((await assign(a.id, [other.employee.ao1], "2027-01-04")).status).toBe("error");
    const theirs = await prisma.leaveType.findFirstOrThrow({ where: { organizationId: other.organizationId } });
    await actions.newEmploymentProfileDraft(idle, form({ profileId: a.id }));
    const draft = await prisma.employmentProfileVersion.findFirstOrThrow({ where: { profileId: a.id, status: "DRAFT" } });
    expect((await actions.saveEmploymentProfileDraft(idle, form({ versionId: draft.id, leave: JSON.stringify([{ leaveTypeId: theirs.id, isOffered: true }]) }))).status).toBe("error");
    signedIn.organizationId = other.organizationId;
    expect((await assign(a.id, [other.employee.ao1], "2027-01-04")).status).toBe("error");
    expect((await actions.updateEmploymentProfile(idle, form({ profileId: a.id, name: "Taken" }))).status).toBe("error");
    signedIn.organizationId = o.organizationId;
    signedIn.allowed = false;
    expect((await assign(a.id, [o.employee.ao1], "2027-01-04")).message).toContain("permission");
    expect(await prisma.employeeProfileAssignment.count({ where: { employeeId: { in: [o.employee.ao1, other.employee.ao1] } } })).toBe(0);
  });

  it("writes who did what to the audit trail", async () => {
    const a = await profile("Officers", "Annual leave");
    await assign(a.id, [o.employee.ao1], "2027-01-04");
    const log = await prisma.auditEvent.findMany({ where: { organizationId: o.organizationId, entityType: { in: ["EmploymentProfile", "EmploymentProfileVersion", "EmployeeProfileAssignment"] } } });
    expect(log.map((row) => row.action).sort()).toEqual(["CREATE", "CREATE", "UPDATE", "UPDATE"]);
    expect(log.every((row) => row.userId === o.user.adm)).toBe(true);
  });
});
