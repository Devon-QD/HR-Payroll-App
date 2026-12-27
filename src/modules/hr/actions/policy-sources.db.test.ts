/** The source register and templates against a THROW-AWAY database (HR_TEST_DATABASE_URL; never staging). */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { makeDbOrg } from "@/src/modules/governance/services/db-fixture";

const signedIn = vi.hoisted(() => ({ organizationId: "", userId: "", allowed: true }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/src/lib/audit-request-metadata", () => ({ getAuditRequestMetadata: async () => ({}) }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({ getSessionOrganizationId: async () => signedIn.organizationId }));
vi.mock("@/src/modules/auth/data/get-user-capabilities", () => ({
  requireActor: async () => (signedIn.allowed ? { ok: true, actor: { userId: signedIn.userId } } : { ok: false, message: "You don't have permission to do that." }),
  getUserCapabilities: async () => ({ can: () => signedIn.allowed }),
}));
vi.mock("@/src/lib/today", async (original) => ({ ...(await original<object>()), todayIsoDate: () => "2027-01-04" }));

const url = process.env.HR_TEST_DATABASE_URL;
const idle = { status: "idle", message: "" } as const;
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

describe.skipIf(!url)("policy sources (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let sources: typeof import("./manage-policy-sources");
  let profiles: typeof import("./manage-employment-profiles");
  let data: typeof import("@/src/modules/hr/data/get-policy-sources");
  let o: Awaited<ReturnType<typeof makeDbOrg>>;
  let vacation: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    sources = await import("./manage-policy-sources");
    profiles = await import("./manage-employment-profiles");
    data = await import("@/src/modules/hr/data/get-policy-sources");
  });
  beforeEach(async () => {
    o = await makeDbOrg(prisma);
    Object.assign(signedIn, { organizationId: o.organizationId, userId: o.user.adm, allowed: true });
    vacation = (await prisma.leaveType.findFirstOrThrow({ where: { organizationId: o.organizationId } })).id;
    await prisma.leaveType.update({ where: { id: vacation }, data: { category: "VACATION", requiresBalance: true } });
  });
  const add = async (values: Record<string, string> = {}) => (await sources.savePolicySource(idle, form({ kind: "CIRCULAR", title: "Leave circular", link: "https://example.com/c.pdf", ...values }))).id!;
  const status = (id: string, next: string, read = true) => sources.setPolicySourceStatus(idle, form({ id, status: next, ...(read ? { read: "on" } : {}) }));

  it("needs a document and a tick to be checked, and a new check after a change", async () => {
    const bare = await add({ title: "No document", link: "" });
    expect((await status(bare, "VERIFIED")).message).toContain("Add the document");
    const id = await add();
    expect((await status(id, "VERIFIED", false)).status).toBe("error");
    expect((await status(id, "VERIFIED")).status).toBe("success");
    const save = (values: Record<string, string>) => sources.savePolicySource(idle, form({ id, kind: "CIRCULAR", title: "Leave circular", link: "https://example.com/c.pdf", ...values }));
    await save({ notes: "Seen" });
    expect(await prisma.policySource.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "VERIFIED", checkedByUserId: o.user.adm });
    expect((await save({ title: "Another circular" })).message).toContain("review again");
    expect(await prisma.policySource.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "NEEDS_REVIEW", checkedByUserId: null });
  });

  it("the starting list is added once and never overwrites an entry", async () => {
    const mine = await add({ title: "maternity protection act, chapter 45:57", notes: "Ours" });
    await sources.addTemplateSources(idle, new FormData());
    const count = await prisma.policySource.count({ where: { organizationId: o.organizationId } });
    expect((await sources.addTemplateSources(idle, new FormData())).message).toContain("already");
    expect(await prisma.policySource.count({ where: { organizationId: o.organizationId } })).toBe(count);
    expect(await prisma.policySource.findUniqueOrThrow({ where: { id: mine } })).toMatchObject({ notes: "Ours", status: "NEEDS_REVIEW" });
    expect(await prisma.policySource.count({ where: { organizationId: o.organizationId, status: "VERIFIED" } })).toBe(0);
  });

  it("a template is a draft that changes nobody, and can't be activated until its sources are checked", async () => {
    await o.leave("ao1");
    const before = { type: await prisma.leaveType.findUniqueOrThrow({ where: { id: vacation } }), balance: await o.balance("ao1") };
    const made = await sources.createProfileFromTemplate(idle, form({ templateKey: "contract" }));
    expect(made.status).toBe("success");
    const draft = await prisma.employmentProfileVersion.findFirstOrThrow({ where: { profileId: made.id! }, include: { amounts: true, sourceLinks: true } });
    expect(draft).toMatchObject({ status: "DRAFT", effectiveFrom: null });
    expect(draft.amounts.filter((row) => row.leaveTypeId === vacation).map((row) => Number(row.daysPerYear)).sort()).toEqual([15, 20, 20, 25]);
    expect(draft.amounts.every((row) => row.sourceId && row.sourceClause)).toBe(true);
    expect(await prisma.employeeProfileAssignment.count({ where: { profileId: made.id! } })).toBe(0);
    expect({ type: await prisma.leaveType.findUniqueOrThrow({ where: { id: vacation } }), balance: await o.balance("ao1") }).toEqual(before);

    const activate = () => profiles.activateEmploymentProfileVersion(idle, form({ versionId: draft.id, effectiveFrom: "2027-01-04", reviewed: "on" }));
    expect((await activate()).message).toContain("needs HR review");
    for (const link of draft.sourceLinks) expect((await status(link.sourceId, "VERIFIED")).status).toBe("success");
    expect((await activate()).status).toBe("success");
    // The next draft keeps where each number came from.
    await profiles.newEmploymentProfileDraft(idle, form({ profileId: made.id! }));
    const next = await prisma.employmentProfileVersion.findFirstOrThrow({ where: { profileId: made.id!, status: "DRAFT" }, include: { amounts: true, sourceLinks: true } });
    expect(next.amounts.map((row) => row.sourceId)).toEqual(draft.amounts.map((row) => row.sourceId));
    expect(next.sourceLinks).toHaveLength(draft.sourceLinks.length);
    expect((await sources.createProfileFromTemplate(idle, form({ templateKey: "contract" }))).message).toContain("already a profile");
  });

  it("a linked source shows its rule, can't be deleted, and unlinking leaves the rule alone", async () => {
    const id = await add();
    const link = () => sources.linkPolicySource(idle, form({ id, target: `leaveType:${vacation}`, clause: "Page 2" }));
    expect((await link()).status).toBe("success");
    expect((await link()).message).toContain("already there");
    const [record] = await data.getPolicySources(o.organizationId, id);
    expect(record!.uses).toMatchObject([{ clause: "Page 2", inForce: true, href: `/people/leave/types/${vacation}` }]);
    expect((await sources.deletePolicySource(idle, form({ id }))).message).toContain("relies on this source");
    await sources.linkPolicySource(idle, form({ id, removeLinkId: record!.uses[0]!.linkId! }));
    expect((await sources.deletePolicySource(idle, form({ id }))).status).toBe("success");
    expect(await prisma.leaveType.count({ where: { id: vacation } })).toBe(1);
  });

  it("refuses people without permission and another organisation's records", async () => {
    const id = await add();
    signedIn.allowed = false;
    expect((await sources.savePolicySource(idle, form({ kind: "ACT", title: "An Act" }))).status).toBe("error");
    expect((await status(id, "VERIFIED")).status).toBe("error");
    signedIn.allowed = true;
    const other = await makeDbOrg(prisma);
    signedIn.organizationId = other.organizationId;
    expect((await status(id, "VERIFIED")).message).toContain("couldn't find");
    expect((await sources.linkPolicySource(idle, form({ id, target: `leaveType:${vacation}` }))).status).toBe("error");
    expect((await sources.deletePolicySource(idle, form({ id }))).message).toBe("Deleted.");
    expect(await prisma.policySource.count({ where: { id } })).toBe(1);
    const theirs = await add({ title: "Theirs" });
    expect((await sources.linkPolicySource(idle, form({ id: theirs, target: `leaveType:${vacation}` }))).message).toContain("no longer exists");
  });
});
