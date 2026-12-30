/** The Approvals page's policies, and claims and requisitions that follow them. THROW-AWAY database only. */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { stage } from "@/src/modules/governance/lib/fixture";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import type { Place, Sentence, SentenceVerb } from "@/src/modules/governance/lib/sentence";
import { day, makeDbOrg, type Who } from "./db-fixture";

vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({ createSystemNotification: async () => undefined }));

const url = process.env.HR_TEST_DATABASE_URL;
const say = (...steps: [Place["kind"] | Place, SentenceVerb][]): Sentence => ({ steps: steps.map(([who, verb]) => ({ key: null, verb, who: typeof who === "string" ? ({ kind: who } as Place) : who, moveOnDays: null })), tellBetween: false, reminderDays: 2 });

describe.skipIf(!url)("approval policies (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let policies: typeof import("./policies");
  let engine: typeof import("./engine");
  let templates: typeof import("./templates");
  let setup: typeof import("./authority-setup");
  let review: typeof import("./workflow-review");
  let policy: typeof import("./policy");
  let rounds: typeof import("./governed-requests");
  let req: typeof import("@/src/modules/registry/services/registry-requisitions");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    [policies, engine, templates, setup, review, policy, rounds, req] = await Promise.all([import("./policies"), import("./engine"), import("./templates"), import("./authority-setup"), import("./workflow-review"), import("./policy"), import("./governed-requests"), import("@/src/modules/registry/services/registry-requisitions")]);
  }, 60_000);

  async function ready(topDecider = true) {
    const o = await makeDbOrg(prisma), { organizationId } = o;
    if (topDecider) await prisma.$transaction(async (tx) => policy.saveGovernancePolicy(tx, organizationId, { ...(await policy.getGovernancePolicy(organizationId, tx)), topDecider: o.user.adm }));
    const actor = (who: Who) => ({ userId: o.user[who], organizationId });
    const gm: Place = { kind: "POSITION", positionId: o.seat.gm };
    const save = async (kind: string, sentence: Sentence) => policies.savePolicy(actor("gm"), { kind, sentence, seen: (await policies.loadPolicy(organizationId, kind))!.seen });
    const task = (subjectId: string) => prisma.workflowTask.findFirstOrThrow({ where: { instance: { subjectId }, status: "PENDING" } });
    const decide = async (who: Who, subjectId: string, decision: "COMPLETE" | "RETURN" | "REJECT" = "COMPLETE", comment: string | null = null) => engine.decideTask({ taskId: (await task(subjectId)).id, organizationId, actorUserId: o.user[who], decision, comment });
    return { o, organizationId, actor, gm, save, task, decide };
  }

  it("says what to do when nobody is above the person at the top", async () => {
    const t = await ready(false);
    expect(await t.save("leave.vacation", say(["SUPERVISOR", "APPROVE"]))).toMatchObject({ ok: false, message: expect.stringMatching(/Gita Moore.*When someone is away/) });
  });

  it("saves one policy for everyone, and it fits where each person stands", async () => {
    const t = await ready();
    expect(await t.save("leave.vacation", say(["SUPERVISOR", "ACKNOWLEDGE"], [t.gm, "APPROVE"]))).toMatchObject({ ok: true });
    const page = (await policies.loadPolicy(t.organizationId, "leave.vacation"))!;
    expect(page).toMatchObject({ from: "OWN", custom: false });
    const route = (who: Who) => page.people.find((p) => p.employeeId === t.o.employee[who])!;
    expect(route("ao1").text).toBe("Sam Uddin acknowledges. Gita Moore approves.");
    expect(route("ao2").text).toBe("Femi Noel acknowledges. Gita Moore approves.");
    // The same title, two different lines. And whoever reports to the General Manager signs once.
    expect(route("fin").text).toBe("Gita Moore approves.");
    expect(route("gm").text).toBe("Alicia Thompson approves.");
    expect(page.people.every((p) => p.state === "OK")).toBe(true);
    // Saved again: the same workflow, one version on, and an old copy of the page is refused.
    expect(await t.save("leave.vacation", say(["SUPERVISOR", "APPROVE"]))).toMatchObject({ ok: true });
    expect((await policies.loadPolicy(t.organizationId, "leave.vacation"))!).toMatchObject({ workflowId: page.workflowId });
    expect(await policies.savePolicy(t.actor("gm"), { kind: "leave.vacation", sentence: say([t.gm, "APPROVE"]), seen: page.seen })).toMatchObject({ ok: false });
    expect(await prisma.governanceRule.count({ where: { organizationId: t.organizationId, kind: "WORKFLOW", contextCode: "leave.vacation", endedAt: null } })).toBe(1);
  });

  it("a kind that shares a workflow gets its own, and an unpublished draft is never written over", async () => {
    const t = await ready();
    const made = await templates.createTemplate(t.actor("gm"), { name: "All leave", family: "leave", graph: linearGraph([stage({ key: "a", action: "APPROVE" })]) });
    if (!made.ok) throw new Error(made.message);
    await templates.publishDraft(t.actor("gm"), { templateId: made.templateId, org: await loadOrgSnapshot(t.organizationId) });
    await setup.setRules(t.actor("gm"), [{ kind: "WORKFLOW", contextCode: "leave", scopeType: "ORGANIZATION", scopeId: null, templateId: made.templateId, effectiveFrom: day("2026-01-01"), reason: "Test" }]);
    expect(await policies.loadPolicy(t.organizationId, "leave.sick")).toMatchObject({ from: "SHARED" });
    expect(await t.save("leave.sick", say(["HEAD", "APPROVE"]))).toMatchObject({ ok: true });
    expect(await policies.loadPolicy(t.organizationId, "leave.personal")).toMatchObject({ workflowId: made.templateId });
    const own = (await policies.loadPolicy(t.organizationId, "leave.sick"))!.workflowId!;
    expect(own).not.toBe(made.templateId);
    await templates.saveDraft(t.actor("gm"), { templateId: own, graph: linearGraph([stage({ key: "z", action: "APPROVE" })]) });
    expect(await t.save("leave.sick", say(["SUPERVISOR", "APPROVE"]))).toMatchObject({ ok: false, message: expect.stringContaining("draft") });
  });

  it("when changes are checked, the policy starts only once someone else approves it", async () => {
    const t = await ready();
    await prisma.$transaction(async (tx) => policy.saveGovernancePolicy(tx, t.organizationId, { ...(await policy.getGovernancePolicy(t.organizationId, tx)), approveWorkflowChanges: true }));
    const permission = await prisma.permission.upsert({ where: { code: review.PUBLISH }, update: {}, create: { code: review.PUBLISH, name: "Publish workflows", moduleKey: "governance" } });
    const role = await prisma.role.create({ data: { code: `PUB_${t.o.code}`, name: "Publisher", permissions: { create: { permissionId: permission.id } } } });
    await prisma.userRole.create({ data: { userId: t.o.user.adm, roleId: role.id } });
    expect(await t.save("expense.claim", say(["SUPERVISOR", "APPROVE"]))).toMatchObject({ ok: true });
    expect(await rounds.policyFor(t.organizationId, t.o.employee.ao1, "expense.claim")).toEqual({ ok: true, definitionId: null });
    const waiting = await prisma.approvalPolicyVersion.findFirstOrThrow({ where: { organizationId: t.organizationId, status: "SUBMITTED" } });
    const org = await loadOrgSnapshot(t.organizationId);
    expect(await review.decideVersion(t.actor("adm"), { versionId: waiting.id, approve: true, note: "Fine", seen: waiting.updatedAt.toISOString(), org, impact: waiting.impact as never })).toMatchObject({ ok: true });
    expect(await rounds.policyFor(t.organizationId, t.o.employee.ao1, "expense.claim")).toMatchObject({ ok: true, definitionId: expect.any(String) });
  });

  it("ends an exception, and the policy applies again", async () => {
    const t = await ready();
    await t.save("leave.vacation", say(["SUPERVISOR", "APPROVE"]));
    await setup.setRules(t.actor("gm"), [{ kind: "RELATIONSHIP", contextCode: "leave.vacation", scopeType: "EMPLOYEE", scopeId: t.o.employee.ao1, targetUserId: t.o.user.gm, effectiveFrom: day("2026-01-01"), reason: "Test" }]);
    const text = async () => (await policies.loadPolicy(t.organizationId, "leave.vacation"))!.people.find((p) => p.employeeId === t.o.employee.ao1)!.text;
    expect(await text()).toBe("Gita Moore approves.");
    const [found] = await policies.listPolicyExceptions(t.organizationId);
    expect(found).toMatchObject({ kind: "RELATIONSHIP", goes: "Gita Moore" });
    expect(await policies.endPolicyException(t.actor("gm"), found!)).toMatchObject({ ok: true });
    expect(await text()).toBe("Sam Uddin approves.");
  });

  it("a claim follows the policy; sent back and sent again it gets a new route", async () => {
    const t = await ready();
    expect(await t.save("expense.claim", say(["SUPERVISOR", "ACKNOWLEDGE"]))).toMatchObject({ ok: false });
    expect(await t.save("expense.claim", say(["SUPERVISOR", "ACKNOWLEDGE"], [t.gm, "APPROVE"]))).toMatchObject({ ok: true });
    const category = await prisma.expenseCategory.create({ data: { organizationId: t.organizationId, name: "Travel" } });
    const claim = await prisma.expenseClaim.create({ data: { organizationId: t.organizationId, claimNumber: "EXP-1", employeeId: t.o.employee.ao1, categoryId: category.id, amount: 120, incurredOn: day("2026-12-01"), description: "Taxi", createdByUserId: t.o.user.ao1 } });
    const send = async () => {
      const chosen = await rounds.policyFor(t.organizationId, t.o.employee.ao1, "expense.claim");
      if (!chosen.ok || !chosen.definitionId) throw new Error("no policy");
      return prisma.$transaction(async (tx) => {
        await tx.expenseClaim.update({ where: { id: claim.id }, data: { status: "SUBMITTED" } });
        const round = await rounds.nextRound(tx, "ExpenseClaim", claim.id);
        await engine.startWorkflow(tx, { subjectType: "ExpenseClaim", ...round, definitionId: chosen.definitionId!, startedByUserId: t.o.user.ao1 });
        return round.subjectId;
      });
    };
    const first = await send();
    expect(first).toBe(claim.id);
    expect(await t.decide("ao1", first)).toMatchObject({ ok: false });
    const viewer = (who: Who) => ({ ...t.actor(who), permissions: [] as string[] });
    expect((await rounds.waitingRequests(viewer("sup"), "ExpenseClaim", "mine")).map((w) => w.recordId)).toEqual([claim.id]);
    expect(await rounds.hasPart(viewer("gm"), "ExpenseClaim", claim.id)).toBe(false);
    expect(await t.decide("sup", first)).toMatchObject({ ok: true, outcome: null });
    expect(await t.decide("gm", first, "RETURN", "Add the receipt")).toMatchObject({ ok: true });
    expect(await prisma.expenseClaim.findUniqueOrThrow({ where: { id: claim.id } })).toMatchObject({ status: "RETURNED", decisionNote: "Add the receipt" });
    const second = await send();
    expect(second).toBe(`${claim.id}#2`);
    await t.decide("sup", second);
    expect(await t.decide("gm", second)).toMatchObject({ ok: true, outcome: "APPROVED" });
    expect(await prisma.expenseClaim.findUniqueOrThrow({ where: { id: claim.id } })).toMatchObject({ status: "APPROVED", decidedByUserId: t.o.user.gm });
    expect(await rounds.hasPart(viewer("sup"), "ExpenseClaim", claim.id)).toBe(true);
    // Notices and history point at the claim itself, whichever time through it was.
    expect(await prisma.auditEvent.count({ where: { organizationId: t.organizationId, entityType: "ExpenseClaim", entityId: { contains: "#" } } })).toBe(0);
  });

  it("a requisition follows the policy, its amount counts, and its signed steps stay on the reference", async () => {
    const t = await ready();
    expect(await t.save("registry.requisition", say(["SUPERVISOR", "APPROVE"], [t.gm, "APPROVE"]))).toMatchObject({ ok: true });
    const type = await prisma.registryReferenceType.create({ data: { organizationId: t.organizationId, code: "RQ", name: "Requisition", recordKind: "REQUISITION" } as never });
    const record = await prisma.registryRecord.create({ data: { organizationId: t.organizationId, referenceTypeId: type.id, subject: "Two laptops", referenceNumber: "RQ/1", createdByUserId: t.o.user.ao1, requisition: { create: { organizationId: t.organizationId, requesterUserId: t.o.user.ao1, requesterEmployeeId: t.o.employee.ao1, totalAmount: 9000, lines: { create: [{ lineNo: 1, description: "Laptop", quantity: 2, unitPrice: 4500, amount: 9000 }] } } } } as never });
    const v = { ...t.actor("ao1"), departmentId: null, timeZone: "America/Port_of_Spain", settings: { enabled: true, displayName: "Registry", off: [], ceiling: "WARN" }, canEdit: false, canViewAll: false } as never;
    await req.submitRequisition(v, record.id, {});
    expect((await req.listApprovalsFor(t.actor("sup"))).map((r) => r.recordId)).toEqual([record.id]);
    expect(await req.listApprovalsFor(t.actor("gm"))).toEqual([]);
    expect(await req.getRequisition(t.actor("ao2"), record.id, null)).toBeNull();
    const seen = await req.getRequisition(t.actor("sup"), record.id, null);
    expect(seen).toMatchObject({ canDecide: false, route: { workflow: { act: expect.anything() } } });
    await t.decide("sup", record.id);
    await t.decide("gm", record.id, "RETURN", "Get another quote");
    expect(await prisma.registryRequisition.findUniqueOrThrow({ where: { recordId: record.id } })).toMatchObject({ status: "RETURNED", round: 1 });
    await req.submitRequisition(v, record.id, {});
    const second = `${record.id}#2`;
    await t.decide("sup", second);
    expect(await t.decide("gm", second)).toMatchObject({ ok: true, outcome: "APPROVED" });
    expect(await prisma.registryRequisition.findUniqueOrThrow({ where: { recordId: record.id } })).toMatchObject({ status: "APPROVED", round: 2 });
    const steps = await prisma.registryApprovalStep.findMany({ where: { recordId: record.id }, orderBy: [{ round: "asc" }, { sequence: "asc" }] });
    expect(steps.map((s) => `${s.round}:${s.status}`)).toEqual(["1:APPROVED", "1:RETURNED", "2:APPROVED", "2:APPROVED"]);
  });

  it("a requisition withdrawn stops its route", async () => {
    const t = await ready();
    await t.save("registry.requisition", say(["SUPERVISOR", "APPROVE"]));
    const type = await prisma.registryReferenceType.create({ data: { organizationId: t.organizationId, code: "RQ", name: "Requisition", recordKind: "REQUISITION" } as never });
    const record = await prisma.registryRecord.create({ data: { organizationId: t.organizationId, referenceTypeId: type.id, subject: "Chairs", referenceNumber: "RQ/2", createdByUserId: t.o.user.ao1, requisition: { create: { organizationId: t.organizationId, requesterUserId: t.o.user.ao1, requesterEmployeeId: t.o.employee.ao1, lines: { create: [{ lineNo: 1, description: "Chair", quantity: 1, unitPrice: 5, amount: 5 }] } } } } as never });
    const v = { ...t.actor("ao1"), departmentId: null, settings: { enabled: true, displayName: "Registry", off: [], ceiling: "WARN" } } as never;
    await req.submitRequisition(v, record.id, {});
    await req.cancelRequisition(v, record.id, "Not needed now", {});
    expect(await prisma.workflowInstance.findFirstOrThrow({ where: { subjectId: record.id } })).toMatchObject({ status: "CANCELLED" });
    expect(await req.listApprovalsFor(t.actor("sup"))).toEqual([]);
  });
});
