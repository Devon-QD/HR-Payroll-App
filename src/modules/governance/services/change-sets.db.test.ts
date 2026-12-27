/**
 * Planned reporting changes: nothing moves early, a second person approves
 * where asked, every line moves or none does, and the old line is kept.
 *
 * Skipped unless HR_TEST_DATABASE_URL points at a THROW-AWAY database with
 * the migrations applied (never staging or production).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { DEFAULT_POLICY } from "@/src/modules/governance/lib/model";
import { makeDbOrg, type Who } from "@/src/modules/governance/services/db-fixture";

vi.mock("server-only", () => ({}));

const url = process.env.HR_TEST_DATABASE_URL;
const TODAY = "2099-01-05", START = "2099-02-01";

describe.skipIf(!url)("Planned reporting changes (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let sets: typeof import("./change-sets");
  let policy: typeof import("./policy");
  let view: typeof import("../data/change-sets");
  let linesOn: typeof import("../data/lines-on");
  let snapshot: typeof import("../data/load-snapshot");
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = (await import("@/lib/prisma")).prisma;
    sets = await import("./change-sets");
    policy = await import("./policy");
    view = await import("../data/change-sets");
    linesOn = await import("../data/lines-on");
    snapshot = await import("../data/load-snapshot");
  });

  async function setup(options: { approve?: boolean; hr?: Who[] } = {}) {
    const org = await makeDbOrg(prisma);
    const permission = await prisma.permission.upsert({ where: { code: "people.manage" }, update: {}, create: { code: "people.manage", name: "Manage people", moduleKey: "hr" } });
    const role = await prisma.role.create({ data: { code: `HR_${org.code}`, name: `HR ${org.code}`, permissions: { create: { permissionId: permission.id } } } });
    for (const who of options.hr ?? (["gm", "adm"] as Who[])) await prisma.userRole.create({ data: { userId: org.user[who], roleId: role.id } });
    if (options.approve) await prisma.$transaction((tx) => policy.saveGovernancePolicy(tx, org.organizationId, { ...DEFAULT_POLICY, approveReportingChanges: true }));
    const as = (who: Who) => ({ userId: org.user[who], organizationId: org.organizationId });
    const row = (id: string) => prisma.orgChangeSet.findUniqueOrThrow({ where: { id }, include: { items: true } });
    const seen = async (id: string) => (await row(id)).updatedAt.toISOString();
    const to = (moves: Partial<Record<Who, Who | null>>) => Object.entries(moves).map(([who, up]) => ({ positionId: org.seat[who as Who], reportsToPositionId: up ? org.seat[up] : null }));
    const draft = async (by: Who, moves: Partial<Record<Who, Who | null>>, on = START, title = "Finance moves") => {
      const r = await sets.saveChangeSet(as(by), { id: null, seen: null, title, reason: "", effectiveOn: on, lines: to(moves) }, TODAY);
      if (!r.ok) throw new Error(r.message);
      return r.id;
    };
    const submit = async (by: Who, id: string) => sets.submitChangeSet(as(by), { id, seen: await seen(id) }, TODAY);
    const decide = async (by: Who, id: string, approve = true, note = approve ? "" : "Not this year.") => sets.decideChangeSet(as(by), { id, approve, note, seen: await seen(id) }, TODAY);
    const up = async (who: Who) => (await prisma.position.findUniqueOrThrow({ where: { id: org.seat[who] } })).reportsToPositionId;
    const history = (who: Who) => prisma.reportingLineHistory.findMany({ where: { positionId: org.seat[who] }, orderBy: { replacedAt: "asc" } });
    const audited = (id: string) => prisma.auditEvent.findMany({ where: { entityType: "OrgChangeSet", entityId: id }, orderBy: { createdAt: "asc" } }).then((r) => r.map((e) => e.action));
    return { ...org, as, row, seen, to, draft, submit, decide, up, history, audited };
  }

  it("moves nothing before the day, then once, and keeps the old line", async () => {
    const s = await setup();
    const id = await s.draft("gm", { ao1: "fin", sup: "gm" });
    expect(await s.up("ao1")).toBe(s.seat.sup);
    expect(await s.submit("gm", id)).toMatchObject({ ok: true, message: expect.stringContaining("takes effect on") });
    expect(await sets.applyChangeSet(id, "2099-01-31")).toBe("NOTHING");
    expect(await s.up("ao1")).toBe(s.seat.sup);
    expect((await Promise.all([sets.applyChangeSet(id, START), sets.applyChangeSet(id, START)])).sort()).toEqual(["APPLIED", "NOTHING"]);
    expect([await s.up("ao1"), await s.up("sup")]).toEqual([s.seat.fin, s.seat.gm]);
    expect(await s.history("ao1")).toEqual([expect.objectContaining({ reportsToPositionId: s.seat.sup, changeSetId: id, assignmentId: null })]);
    expect(await s.row(id)).toMatchObject({ status: "APPLIED", decidedByUserId: null, impact: { lines: expect.arrayContaining([expect.objectContaining({ position: "Accounts Officer (AO-001)" })]) } });
    expect(await s.audited(id)).toEqual(["CREATE", "SCHEDULE", "APPLY"]);
    expect(await sets.cancelChangeSet(s.as("gm"), { id, reason: "Too late now." })).toMatchObject({ ok: false });
  });

  it("needs someone else to approve when the organisation asks for it", async () => {
    const s = await setup({ approve: true });
    const id = await s.draft("gm", { ao1: "fin" });
    expect(await s.submit("gm", id)).toMatchObject({ ok: true, message: expect.stringContaining("Sent for approval") });
    expect(await prisma.notificationRecipient.count({ where: { userId: s.user.adm, notification: { relatedType: "OrgChangeSet", relatedId: id } } })).toBe(1);
    expect(await sets.applyChangeSet(id, START)).toBe("NOTHING");
    expect(await s.decide("gm", id)).toMatchObject({ ok: false, message: expect.stringContaining("You prepared this") });
    expect((await view.listWaitingChangeSets(s.organizationId, { userId: s.user.gm }))[0]).toMatchObject({ id, waitingOnOthers: true });
    expect((await view.listWaitingChangeSets(s.organizationId, { userId: s.user.adm }))[0]).toMatchObject({ id, waitingOnOthers: false });
    const seen = await s.seen(id);
    const both = await Promise.all([1, 2].map(() => sets.decideChangeSet(s.as("adm"), { id, approve: true, note: "", seen }, TODAY)));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect(await s.row(id)).toMatchObject({ status: "SCHEDULED", decidedByUserId: s.user.adm });
    expect(await s.audited(id)).toEqual(["CREATE", "SUBMIT", "APPROVE"]);
  });

  it("does not let someone approve a move of their own position, unless nobody else can", async () => {
    const s = await setup({ approve: true, hr: ["gm", "adm", "fin"] });
    const id = await s.draft("gm", { adm: "fin" });
    await s.submit("gm", id);
    expect(await s.decide("adm", id)).toMatchObject({ ok: false, message: expect.stringContaining("your own position") });
    expect(await s.decide("fin", id)).toMatchObject({ ok: true });
    const lone = await setup({ approve: true, hr: ["gm"] });
    const only = await lone.draft("gm", { ao1: "fin" });
    expect(await lone.submit("gm", only)).toMatchObject({ message: expect.stringContaining("Nobody else can approve it") });
    expect(await lone.decide("gm", only)).toMatchObject({ ok: true });
    expect((await prisma.auditEvent.findFirstOrThrow({ where: { entityId: only, action: "APPROVE" } })).newValues).toMatchObject({ sameAsAuthor: true });
  });

  it("declines with a reason, and a copy starts a fresh draft", async () => {
    const s = await setup({ approve: true });
    const id = await s.draft("gm", { ao1: "fin" });
    await s.submit("gm", id);
    expect(await s.decide("adm", id, false, "")).toMatchObject({ ok: false });
    expect(await s.decide("adm", id, false)).toMatchObject({ ok: true });
    const copy = await sets.copyChangeSet(s.as("adm"), id, TODAY);
    if (!copy.ok) throw new Error(copy.message);
    expect(await s.row(copy.id)).toMatchObject({ status: "DRAFT", createdByUserId: s.user.adm, items: [expect.objectContaining({ positionId: s.seat.ao1, toPositionId: s.seat.fin })] });
    expect(await s.up("ao1")).toBe(s.seat.sup);
  });

  it("only its author changes a draft, and only the version they saw", async () => {
    const s = await setup();
    const id = await s.draft("gm", { ao1: "fin" });
    const input = { id, seen: await s.seen(id), title: "Renamed", reason: "", effectiveOn: START, lines: s.to({ ao1: "adm" }) };
    expect(await sets.saveChangeSet(s.as("adm"), input, TODAY)).toMatchObject({ ok: false, message: expect.stringContaining("Only the person who prepared") });
    expect(await sets.saveChangeSet(s.as("gm"), input, TODAY)).toMatchObject({ ok: true });
    expect(await sets.saveChangeSet(s.as("gm"), input, TODAY)).toMatchObject({ ok: false, message: expect.stringContaining("changed since") });
    const other = await setup();
    expect(await sets.saveChangeSet(other.as("gm"), { ...input, seen: await s.seen(id) }, TODAY)).toMatchObject({ ok: false });
    expect(await sets.saveChangeSet(other.as("gm"), { ...input, id: null }, TODAY)).toMatchObject({ ok: false, message: expect.stringContaining("couldn't find") });
    expect(await sets.addToChangeSet(s.as("gm"), { id, lines: s.to({ sup: "gm", ao2: "sup" }), title: "" }, TODAY)).toMatchObject({ ok: true });
    expect((await s.row(id)).items).toHaveLength(3);
    // Added again, a position's new line takes the place of the first.
    expect(await sets.addToChangeSet(s.as("gm"), { id, lines: s.to({ sup: "adm" }), title: "" }, TODAY)).toMatchObject({ ok: true });
    expect((await s.row(id)).items.filter((i) => i.positionId === s.seat.sup).map((i) => i.toPositionId)).toEqual([s.seat.adm]);
    expect(await sets.addToChangeSet(s.as("adm"), { id, lines: s.to({ ao2: "adm" }), title: "" }, TODAY)).toMatchObject({ ok: false });
  });

  it("refuses circles, no-change lines and a second plan for the same position", async () => {
    const s = await setup();
    expect(await s.submit("gm", await s.draft("gm", { fin: "adm", adm: "fin" }))).toMatchObject({ ok: false, message: expect.stringContaining("circle") });
    expect(await s.submit("gm", await s.draft("gm", { ao1: "sup" }))).toMatchObject({ ok: false, message: expect.stringContaining("already reports there") });
    expect(await s.submit("gm", await s.draft("gm", {}))).toMatchObject({ ok: false });
    expect(await s.submit("gm", await s.draft("gm", { ao1: "fin" }))).toMatchObject({ ok: true });
    expect(await s.submit("gm", await s.draft("gm", { ao1: "adm" }, "2099-01-20"))).toMatchObject({ ok: false, message: expect.stringContaining("already moves one of these") });
    // A later one builds on the first.
    const later = await s.draft("gm", { ao1: "adm" }, "2099-03-01", "Later");
    expect((await s.row(later)).items[0]!.fromPositionId).toBe(s.seat.fin);
    expect(await s.submit("gm", later)).toMatchObject({ ok: true });
    const org = await snapshot.loadOrgSnapshot(s.organizationId);
    const on = async (day: string) => (await linesOn.withLinesOn(org, day, TODAY)).positions.get(s.seat.ao1)!.reportsToPositionId;
    expect([await on("2099-01-31"), await on(START), await on("2099-03-01")]).toEqual([s.seat.sup, s.seat.fin, s.seat.adm]);
    expect(await sets.applyDueChangeSets("2099-03-02").then((r) => r.applied)).toBeGreaterThanOrEqual(2);
    expect(await s.up("ao1")).toBe(s.seat.adm);
  });

  it("stops the whole set, says why once, and tries again", async () => {
    const s = await setup();
    const id = await s.draft("gm", { ao1: "fin", ao2: "sup" });
    await s.submit("gm", id);
    await prisma.position.update({ where: { id: s.seat.ao1 }, data: { reportsToPositionId: s.seat.adm } });
    expect(await sets.applyChangeSet(id, START)).toBe("STOPPED");
    expect(await sets.applyChangeSet(id, START)).toBe("STOPPED");
    expect(await s.up("ao2")).toBe(s.seat.fin);
    expect((await s.row(id)).problem).toContain("has changed since");
    expect(await prisma.notification.count({ where: { relatedId: id, title: { contains: "could not take effect" } } })).toBe(1);
    await prisma.position.update({ where: { id: s.seat.ao1 }, data: { reportsToPositionId: s.seat.sup } });
    expect(await sets.applyChangeSet(id, START)).toBe("APPLIED");
    expect(await s.row(id)).toMatchObject({ status: "APPLIED", problem: null });
  });

  it("records every replaced line whoever changes it, and shows the day as it was", async () => {
    const s = await setup();
    const move = (up: Who | null) => prisma.position.update({ where: { id: s.seat.ao1 }, data: { reportsToPositionId: up ? s.seat[up] : null } });
    await move("fin");
    await prisma.position.update({ where: { id: s.seat.ao1 }, data: { title: "Accounts Clerk", reportsToPositionId: s.seat.fin } });
    await move("adm");
    await prisma.employeeAssignment.updateMany({ where: { employeeId: s.employee.ao2 }, data: { reportsToPositionId: s.seat.gm } });
    const kept = await s.history("ao1");
    expect(kept.map((h) => [h.reportsToPositionId, h.changeSetId])).toEqual([[s.seat.sup, null], [s.seat.fin, null]]);
    // Pretend they were made on two earlier days.
    await prisma.reportingLineHistory.update({ where: { id: kept[0]!.id }, data: { replacedAt: new Date("2026-06-01T15:00:00Z") } });
    await prisma.reportingLineHistory.update({ where: { id: kept[1]!.id }, data: { replacedAt: new Date("2026-08-01T15:00:00Z") } });
    await prisma.reportingLineHistory.updateMany({ where: { assignment: { employeeId: s.employee.ao2 } }, data: { replacedAt: new Date("2026-08-01T15:00:00Z") } });
    const org = await snapshot.loadOrgSnapshot(s.organizationId);
    const on = async (day: string) => { const o = await linesOn.withLinesOn(org, day, TODAY); return [o.positions.get(s.seat.ao1)!.reportsToPositionId, o.employees.get(s.employee.ao2)!.reportsToPositionId]; };
    expect(await on("2026-05-31")).toEqual([s.seat.sup, null]);
    expect(await on("2026-06-01")).toEqual([s.seat.fin, null]);
    expect(await on("2026-08-01")).toEqual([s.seat.adm, s.seat.gm]);
    expect(await view.listLineHistory(s.organizationId, s.seat.ao1)).toEqual([
      expect.objectContaining({ reportedTo: "Finance Manager (FM-001)", from: "2026-06-01", until: "2026-08-01" }),
      expect.objectContaining({ reportedTo: "Accounts Supervisor (AS-001)", from: null, until: "2026-06-01" }),
    ]);
    expect(await view.listLineHistory((await setup()).organizationId, s.seat.ao1)).toEqual([]);
    expect(await linesOn.lineHistorySince()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Deleting a position others answered to keeps their history and does not fail.
    await prisma.position.update({ where: { id: s.seat.ao2 }, data: { reportsToPositionId: s.seat.ao1 } });
    await prisma.employeeAssignment.updateMany({ where: { employeeId: s.employee.ao1 }, data: { positionId: null } });
    await prisma.employee.update({ where: { id: s.employee.ao1 }, data: { positionId: null } });
    await prisma.position.delete({ where: { id: s.seat.ao1 } });
    expect((await s.history("ao2")).map((h) => h.reportsToPositionId)).toEqual([s.seat.fin, s.seat.ao1]);
    expect((await view.listLineHistory(s.organizationId, s.seat.ao2))[0]).toMatchObject({ reportedTo: "a position that no longer exists" });
  });

  it("shows a discarded draft to nobody", async () => {
    const s = await setup();
    const id = await s.draft("gm", { ao1: "fin" });
    expect(await sets.cancelChangeSet(s.as("adm"), { id, reason: "" })).toMatchObject({ ok: false });
    expect(await sets.cancelChangeSet(s.as("gm"), { id, reason: "" })).toMatchObject({ ok: true });
    expect(await view.listChangeSets(s.organizationId, { userId: s.user.gm })).toEqual([]);
  });
});
