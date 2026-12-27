/** Appraisals and appeals on Workflow Studio routes, against a THROW-AWAY database. */
import { beforeAll, describe, expect, it, vi } from "vitest";

import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { stage } from "@/src/modules/governance/lib/fixture";
import { linearGraph } from "@/src/modules/governance/lib/graph";
import { appraisalGraph } from "@/src/modules/governance/lib/graph-edit";
import type { WorkflowGraph } from "@/src/modules/governance/lib/model";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { day, makeDbOrg, type Who } from "./db-fixture";

const scope = vi.hoisted(() => ({ organizationId: "" }));
vi.mock("server-only", () => ({}));
vi.mock("@/src/modules/notifications/services/create-system-notification", () => ({ createSystemNotification: async () => undefined }));
vi.mock("@/src/modules/auth/lib/organization-scope", () => ({ getSessionOrganizationId: async () => scope.organizationId, requireSessionOrganizationId: async () => scope.organizationId }));

const url = process.env.HR_TEST_DATABASE_URL;
const SUBJECT = { kind: "SUBJECT" as const };

describe.skipIf(!url)("appraisals on Workflow Studio (database)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let engine: typeof import("./engine");
  let templates: typeof import("./templates");
  let setup: typeof import("./authority-setup");
  let ga: typeof import("@/src/modules/appraisals/services/governed-appraisals");
  let data: typeof import("@/src/modules/appraisals/data/get-appraisals");
  let queue: typeof import("@/src/modules/governance/data/exceptions");
  let activation: typeof import("@/src/modules/appraisals/services/appraisal-activation");
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma;
    engine = await import("./engine");
    templates = await import("./templates");
    setup = await import("./authority-setup");
    ga = await import("@/src/modules/appraisals/services/governed-appraisals");
    data = await import("@/src/modules/appraisals/data/get-appraisals");
    queue = await import("@/src/modules/governance/data/exceptions");
    activation = await import("@/src/modules/appraisals/services/appraisal-activation");
  });

  async function ready(graph: WorkflowGraph | null = appraisalGraph()) {
    const o = await makeDbOrg(prisma);
    scope.organizationId = o.organizationId;
    const permission = await prisma.permission.upsert({ where: { code: "people.manage" }, update: {}, create: { code: "people.manage", name: "Manage people", moduleKey: "people" } });
    const role = await prisma.role.create({ data: { code: `HR_${o.code}`, name: `HR ${o.code}`, permissions: { create: { permissionId: permission.id } } } });
    await prisma.userRole.create({ data: { userId: o.user.adm, roleId: role.id } });
    const actor = (who: Who) => ({ userId: o.user[who], organizationId: o.organizationId, employeeId: o.employee[who] });
    const as = (who: Who) => ({ userId: o.user[who], employeeId: o.employee[who], permissions: who === "adm" ? ["people.manage", "leave.manage"] : [] }) as unknown as UserCapabilities;
    const publish = async (g: WorkflowGraph, code: string, name = code) => {
      const made = await templates.createTemplate(actor("gm"), { name, family: "appraisal", graph: g });
      if (!made.ok) throw new Error(made.message);
      expect(await templates.publishDraft(actor("gm"), { templateId: made.templateId, org: await loadOrgSnapshot(o.organizationId) })).toMatchObject({ ok: true });
      expect(await setup.setRules(actor("gm"), [{ kind: "WORKFLOW", contextCode: code, scopeType: "ORGANIZATION", scopeId: null, templateId: made.templateId, effectiveFrom: day("2026-01-01"), reason: "Test" }])).toMatchObject({ ok: true });
    };
    if (graph) await publish(graph, "appraisal");
    const template = await prisma.appraisalTemplate.create({ data: { organizationId: o.organizationId, name: `Annual ${o.code}`, status: "ACTIVE", ratingLabels: [], appealDays: 14 } });
    const start = async (who: Who, kind: string | null = null) => {
      const plan = await ga.planStarts(o.organizationId, [{ id: o.employee[who], name: who }], kind);
      if (!plan.ok) throw new Error(plan.message);
      const a = await prisma.performanceAppraisal.create({
        data: {
          employeeId: o.employee[who], templateId: template.id, title: "2026 appraisal", periodStart: day("2026-01-01"), periodEnd: day("2026-12-31"), reviewDueDate: day("2027-01-31"), status: "IN_PROGRESS", stage: "RATING", ratingScale: "ONE_TO_FIVE", maximumScore: 5, governed: true, kind,
          criteria: { create: ["Accuracy", "Teamwork"].map((title, i) => ({ criterionType: "PERFORMANCE_OBJECTIVE" as const, title, weight: 1, sortOrder: i, sectionTitle: "Work", sectionWeight: 1, sectionSortOrder: 0, allowComment: true })) },
        },
        include: { criteria: { orderBy: { sortOrder: "asc" } } },
      });
      await prisma.$transaction((tx) => ga.startAppraisal(tx, { appraisalId: a.id, definitionId: plan.definitions.get(o.employee[who])!, org: plan.org, startedByUserId: o.user.adm }));
      const [c1, c2] = a.criteria.map((c) => c.id) as [string, string];
      const row = () => prisma.performanceAppraisal.findUniqueOrThrow({ where: { id: a.id }, include: { criteria: { orderBy: { sortOrder: "asc" } }, reviews: true, revisions: { orderBy: { revision: "asc" } }, followUps: true, appeals: true } });
      const task = (key: string) => prisma.workflowTask.findFirst({ where: { stageKey: key, status: { in: ["PENDING", "HELD"] }, instance: { subjectId: a.id } } });
      const act = async (person: Who, key: string, work: unknown, more: Partial<Parameters<typeof engine.decideTask>[0]> = {}) => {
        const t = await task(key);
        if (!t) throw new Error(`${key} is not open`);
        return engine.decideTask({ taskId: t.id, organizationId: o.organizationId, actorUserId: o.user[person], decision: "COMPLETE", comment: null, work, ...more });
      };
      const rate = (x: number, y: number) => ({ ratings: { [c1]: { rating: x, comment: "" }, [c2]: { rating: y, comment: "" } } });
      const finals = (x: number, y: number) => ({ finals: { [c1]: x, [c2]: y } });
      return { id: a.id, c1, c2, row, task, act, rate, finals };
    };
    type Started = Awaited<ReturnType<typeof start>>;
    const sign = (typedName: string) => ({ agreed: true, typedName });
    const yes = (r: unknown) => expect(r).toMatchObject({ ok: true });
    /** ao1's appraisal up to the employee's answer. */
    const toResponse = async (a: Started) => {
      yes(await a.act("ao1", "self", a.rate(4, 4)));
      yes(await a.act("sup", "evaluate", a.rate(2, 3)));
      yes(await a.act("sup", "finals", { ...a.finals(3, 3), supervisorComments: "Steady year." }));
    };
    const toEnd = async (a: Started) => {
      await toResponse(a);
      yes(await a.act("ao1", "respond", { response: "ACCEPT" }));
      yes(await a.act("ao1", "employee", sign("Ana One")));
      yes(await a.act("sup", "supervisor", sign("Sam Uddin")));
      yes(await a.act("adm", "review", {}));
      expect(await a.act("fin", "final", {})).toMatchObject({ ok: true, outcome: "APPROVED" });
    };
    return { o, actor, as, publish, start, sign, yes, toResponse, toEnd };
  }

  it("runs the whole route with a disagreement, and keeps the version the employee disagreed with", async () => {
    const t = await ready();
    const a = await t.start("ao1");
    expect(await a.row()).toMatchObject({ stage: "RATING", supervisorUserId: t.o.user.sup, supervisorSource: "REPORTING_LINE" });
    // Both rate at the same time, and an unfinished form saves nothing.
    expect(await a.act("ao1", "self", { ratings: { [a.c1]: { rating: 4 } } })).toMatchObject({ ok: false, fields: { [a.c2]: expect.any(String) } });
    expect((await a.row()).criteria.every((c) => c.employeeRating == null)).toBe(true);
    expect(await a.act("sup", "self", a.rate(4, 4))).toMatchObject({ ok: false });
    t.yes(await a.act("ao1", "self", a.rate(4, 4)));
    expect((await a.row()).overallScore).toBeNull();
    t.yes(await a.act("sup", "evaluate", a.rate(2, 3)));
    // 70% supervisor, 30% employee, as on the earlier process.
    expect((await a.row()).criteria.map((c) => Number(c.finalRating))).toEqual([2.6, 3.3]);
    expect((await a.row()).stage).toBe("FINALISING");
    t.yes(await a.act("sup", "finals", { ...a.finals(3, 3), supervisorComments: "Steady year." }));
    expect(await a.row()).toMatchObject({ stage: "EMPLOYEE_REVIEW", supervisorComments: "Steady year." });

    expect(await a.act("ao1", "respond", { response: "DISAGREE", queryReason: "No" })).toMatchObject({ ok: false });
    t.yes(await a.act("ao1", "respond", { response: "DISAGREE", queryReason: "I met every target this year." }));
    expect((await a.row()).stage).toBe("QUERIED");
    t.yes(await a.act("sup", "answer", { ...a.finals(4, 3), queryResponse: "Fair point on accuracy." }));
    const after = await a.row();
    expect(after).toMatchObject({ stage: "SIGN_OFF", queryOutcome: "ADJUSTED", queryReason: "I met every target this year.", employeeAcceptedAt: null });
    expect(after.revisions).toHaveLength(1);
    expect(after.revisions[0]).toMatchObject({ reason: "CHANGED", snapshot: { shared: true, response: { accepted: false, reason: "I met every target this year." } } });
    expect((after.revisions[0]!.snapshot as { criteria: { finalRating: number }[] }).criteria.map((c) => c.finalRating)).toEqual([3, 3]);

    // Signing is not agreeing: the disagreement stays.
    expect(await a.act("ao1", "employee", t.sign("Somebody Else"))).toMatchObject({ ok: false });
    t.yes(await a.act("ao1", "employee", t.sign("Ana One")));
    expect((await a.row()).employeeAcceptedAt).toBeNull();
    t.yes(await a.act("sup", "supervisor", t.sign("Sam Uddin")));
    expect((await a.row()).stage).toBe("HR_REVIEW");
    t.yes(await a.act("adm", "review", {}));
    expect(await a.act("ao1", "final", {})).toMatchObject({ ok: false });
    expect(await a.act("fin", "final", {})).toMatchObject({ ok: true, outcome: "APPROVED" });
    const done = await a.row();
    expect(done).toMatchObject({ stage: "APPROVED", status: "COMPLETED", queryReason: "I met every target this year." });
    expect(done.lockedAt && done.appealUntil).toBeTruthy();
    // Nothing about the person's employment was touched.
    expect(await prisma.employee.findUniqueOrThrow({ where: { id: t.o.employee.ao1 } })).toMatchObject({ employmentStatus: "ACTIVE" });
  }, 60_000);

  it("passes over the second look when the employee accepts", async () => {
    const t = await ready();
    const a = await t.start("ao1");
    await t.toEnd(a);
    expect(await prisma.workflowDecision.count({ where: { instance: { subjectId: a.id }, stageKey: "answer" } })).toBe(0);
    expect((await a.row()).revisions).toHaveLength(0);
  }, 60_000);

  it("the same stage finished twice at once counts once", async () => {
    const t = await ready();
    const a = await t.start("ao1");
    const both = await Promise.all([a.act("sup", "evaluate", a.rate(2, 3)), a.act("sup", "evaluate", a.rate(2, 3))]);
    expect(both.some((r) => r.ok)).toBe(true);
    expect(await prisma.workflowDecision.count({ where: { instance: { subjectId: a.id }, stageKey: "evaluate" } })).toBe(1);
  }, 60_000);

  it("can be sent back, never rejected; what was there is kept and both sign again", async () => {
    const t = await ready();
    const a = await t.start("ao1");
    await t.toResponse(a);
    t.yes(await a.act("ao1", "respond", { response: "ACCEPT" }));
    t.yes(await a.act("ao1", "employee", t.sign("Ana One")));
    t.yes(await a.act("sup", "supervisor", t.sign("Sam Uddin")));
    for (const decision of ["REJECT", "RETURN"] as const) expect(await a.act("adm", "review", undefined, { decision, comment: "No good" })).toMatchObject({ ok: false });
    t.yes(await a.act("adm", "review", undefined, { decision: "SEND_BACK", toStageKey: "finals", comment: "The comments do not match the ratings." }));
    const back = await a.row();
    expect(back).toMatchObject({ stage: "FINALISING", employeeAcknowledgedAt: null, supervisorSignedAt: null, employeeAcceptedAt: null, returnedReason: "The comments do not match the ratings." });
    expect(back.supervisorSubmittedAt).not.toBeNull();
    expect(back.revisions[0]).toMatchObject({ reason: "SENT_BACK", snapshot: { signatures: { employee: "Ana One", supervisor: "Sam Uddin" } } });
    const seen = await data.getAppraisalDetail(a.id, t.as("ao1"));
    expect(seen).toMatchObject({ returned: { reason: null }, visibility: { finalRatings: false } });
    t.yes(await a.act("sup", "finals", a.finals(3, 4)));
    expect((await a.row()).stage).toBe("EMPLOYEE_REVIEW");
  }, 60_000);

  it("another reviewer rates blind, and the employee never learns who or what", async () => {
    const base = appraisalGraph();
    const second = stage({ key: "second", name: "Second reviewer", action: "EVALUATE", selector: { kind: "RELATIONSHIP", contextCode: null, level: 2 }, privateNotes: true });
    const graph: WorkflowGraph = { ...base, stages: [...base.stages, second], transitions: [...base.transitions.filter((x) => x.to !== "finals"), ...["self", "evaluate"].map((from) => ({ from, to: "second", condition: null, otherwise: false })), { from: "second", to: "finals", condition: null, otherwise: false }] };
    const t = await ready(graph);
    const a = await t.start("ao1");
    // Someone with no part in it gets nothing at all.
    expect(await data.getAppraisalDetail(a.id, t.as("ao2"))).toBeNull();
    expect((await data.getAppraisalDetail(a.id, t.as("adm")))!.visibility).toMatchObject({ employeeRatings: false, supervisorRatings: false });
    t.yes(await a.act("ao1", "self", a.rate(4, 4)));
    t.yes(await a.act("sup", "evaluate", a.rate(2, 3)));
    const fin = await data.getAppraisalDetail(a.id, t.as("fin"));
    expect(fin).toMatchObject({ roles: ["reviewer"], governed: { act: { part: "REVIEWER" } }, visibility: { employeeRatings: false, supervisorRatings: false, finalRatings: false } });
    expect(fin!.criteria.every((c) => c.employeeRating == null && c.supervisorRating == null && c.finalRating == null)).toBe(true);

    const task = (await a.task("second"))!;
    const drafter = { userId: t.o.user.fin, organizationId: t.o.organizationId, permissions: [] };
    expect(await ga.saveDraft(drafter, { appraisalId: a.id, taskId: task.id, work: { ratings: { [a.c1]: { rating: 5 } } }, expected: null })).toMatchObject({ ok: true });
    expect(await ga.saveDraft({ ...drafter, userId: t.o.user.ao2 }, { appraisalId: a.id, taskId: task.id, work: a.rate(1, 1), expected: null })).toMatchObject({ ok: false });
    expect((await a.row()).reviews[0]).toMatchObject({ submittedAt: null, reviewerUserId: t.o.user.fin });
    // A draft is nobody else's business.
    expect((await data.getAppraisalDetail(a.id, t.as("adm")))!.governed!.reviews).toEqual([]);
    t.yes(await a.act("fin", "second", { ...a.rate(3, 3), comment: "Private view of the matter" }, { comment: "Private view of the matter" }));

    expect((await data.getAppraisalDetail(a.id, t.as("sup")))!.governed!.reviews).toMatchObject([{ by: "Femi Noel", comment: "Private view of the matter" }]);
    const own = JSON.stringify(await data.getAppraisalDetail(a.id, t.as("ao1")));
    for (const secret of ["Femi", "Noel", "Private view"]) expect(own.includes(secret) ? own.slice(Math.max(0, own.indexOf(secret) - 300), own.indexOf(secret) + 80) : "", secret).toBe("");
    // The supervisor's own ratings and comments are not overwritten by the reviewer's.
    expect((await a.row()).criteria.map((c) => Number(c.supervisorRating))).toEqual([2, 3]);
  }, 60_000);

  it("waits for a supervisor who is away, and holds one nobody can evaluate in the queue", async () => {
    const t = await ready();
    const today = new Date(), iso = (days: number) => new Date(today.getTime() + days * 86_400_000).toISOString().slice(0, 10);
    await t.o.away("sup", iso(-2), iso(5));
    const a = await t.start("ao1");
    expect(await a.task("evaluate")).toMatchObject({ status: "PENDING", assigneeUserId: t.o.user.sup });
    t.yes(await a.act("sup", "evaluate", a.rate(3, 3)));

    // Nobody is above the General Manager.
    const g = await t.start("gm");
    expect(await g.task("evaluate")).toMatchObject({ status: "HELD" });
    const viewer = (who: Who) => ({ userId: t.o.user[who], organizationId: t.o.organizationId, employeeId: t.o.employee[who], permissions: who === "adm" ? ["people.manage"] : [] });
    const rows = await queue.listExceptions(viewer("adm"));
    expect(rows).toMatchObject([{ kind: "HELD", employeeName: "Gita Moore", stageName: "Supervisor evaluation" }]);
    expect(await queue.listExceptions(viewer("sup"))).toEqual([]);
    // Leave managers have no business with appraisals.
    expect(await queue.listExceptions({ ...viewer("sup"), permissions: ["leave.manage"] })).toEqual([]);
    // Nor does anyone sort out their own.
    expect(await queue.listExceptions({ ...viewer("gm"), permissions: ["people.manage"] })).toEqual([]);

    const held = (await g.task("evaluate"))!;
    expect(await engine.assignByHand({ taskId: held.id, organizationId: t.o.organizationId, actorUserId: t.o.user.adm, toUserId: t.o.user.fin, reason: "The Board asked for it." })).toMatchObject({ ok: true });
    expect(await g.row()).toMatchObject({ supervisorUserId: t.o.user.fin, supervisorSource: "HR_OVERRIDE" });
    t.yes(await g.act("gm", "self", g.rate(4, 4)));
    t.yes(await g.act("fin", "evaluate", g.rate(4, 4)));
    // They stay the supervisor for the rest of it.
    expect(await g.task("finals")).toMatchObject({ status: "PENDING", assigneeUserId: t.o.user.fin });
    expect(await queue.listExceptions(viewer("adm"))).toEqual([]);
  }, 60_000);

  it("HR changes the supervisor; a new one starts from nothing", async () => {
    const t = await ready();
    const a = await t.start("ao1");
    const task = (await a.task("evaluate"))!;
    t.yes(await ga.saveDraft({ userId: t.o.user.sup, organizationId: t.o.organizationId, permissions: [] }, { appraisalId: a.id, taskId: task.id, work: a.rate(1, 1), expected: null }));
    t.yes(await ga.changeSupervisor(t.actor("adm"), { appraisalId: a.id, supervisorUserId: t.o.user.ao2, reason: "They worked together all year." }));
    expect(await a.task("evaluate")).toMatchObject({ status: "PENDING", assigneeUserId: t.o.user.ao2 });
    const row = await a.row();
    expect(row).toMatchObject({ supervisorUserId: t.o.user.ao2, supervisorSource: "HR_OVERRIDE" });
    expect(row.criteria.every((c) => c.supervisorRating == null)).toBe(true);
    expect(await data.getAppraisalDetail(a.id, t.as("sup"))).toBeNull();
    t.yes(await a.act("ao2", "evaluate", a.rate(3, 3)));
    t.yes(await a.act("ao1", "self", a.rate(3, 3)));
    expect(await a.task("finals")).toMatchObject({ assigneeUserId: t.o.user.ao2 });
  }, 60_000);

  it("an appeal goes to someone who had no part in it, and upholding keeps the finished version", async () => {
    const t = await ready();
    const a = await t.start("ao1");
    await t.toEnd(a);
    const reason = "Accuracy was measured against the wrong target.";
    expect(await ga.makeAppeal(t.actor("ao1"), { appraisalId: a.id, reason })).toMatchObject({ ok: false, message: expect.stringContaining("not set up") });
    // The usual officer is the supervisor, who took part.
    await t.publish(linearGraph([stage({ key: "decide", name: "Appeal decision", action: "APPROVE" })]), "appraisal.appeal");
    expect(await ga.makeAppeal(t.actor("ao2"), { appraisalId: a.id, reason })).toMatchObject({ ok: false });
    const two = await Promise.all([ga.makeAppeal(t.actor("ao1"), { appraisalId: a.id, reason }), ga.makeAppeal(t.actor("ao1"), { appraisalId: a.id, reason })]);
    expect(two.filter((r) => r.ok)).toHaveLength(1);
    const appeal = (await a.row()).appeals[0]!;
    const task = await prisma.workflowTask.findFirstOrThrow({ where: { instance: { subjectId: appeal.id }, status: { in: ["PENDING", "HELD"] } } });
    expect([t.o.user.sup, t.o.user.fin, t.o.user.adm]).not.toContain(task.assigneeUserId);
    const by = (toUserId: string) => engine.assignByHand({ taskId: task.id, organizationId: t.o.organizationId, actorUserId: t.o.user.adm, toUserId, reason: "Somebody new." });
    expect(await by(t.o.user.sup)).toMatchObject({ ok: false });
    if (task.assigneeUserId !== t.o.user.gm) t.yes(await by(t.o.user.gm));

    const decide = (work: unknown, more: object = {}) => engine.decideTask({ taskId: task.id, organizationId: t.o.organizationId, actorUserId: t.o.user.gm, decision: "COMPLETE", comment: "The target was wrong.", work, ...more });
    expect(await data.getAppraisalDetail(a.id, t.as("gm"))).toMatchObject({ roles: ["reviewer"], governed: { appeal: { list: [{ status: "PENDING", workflow: { act: { action: "APPROVE" } } }] } } });
    expect(await decide({})).toMatchObject({ ok: false });
    expect(await decide(a.finals(3, 3))).toMatchObject({ ok: false });
    expect(await decide(a.finals(4.5, 3))).toMatchObject({ ok: true, outcome: "APPROVED" });
    const row = await a.row();
    expect(row.appeals[0]).toMatchObject({ status: "UPHELD", decidedByUserId: t.o.user.gm });
    expect(row.criteria.map((c) => Number(c.finalRating))).toEqual([4.5, 3]);
    expect(row).toMatchObject({ stage: "APPROVED", employeeSignedName: "Ana One" });
    expect(row.revisions.at(-1)).toMatchObject({ reason: "APPEAL", snapshot: { shared: true } });
    expect(Number(row.revisions.at(-1)!.overallScore)).not.toBe(Number(row.overallScore));
    expect(await ga.makeAppeal(t.actor("ao1"), { appraisalId: a.id, reason })).toMatchObject({ ok: false, message: expect.stringContaining("already been appealed") });
  }, 60_000);

  it("turning an appeal down keeps the ratings; a withdrawn one may be made again", async () => {
    const t = await ready();
    const a = await t.start("ao1");
    await t.toEnd(a);
    await t.publish(linearGraph([stage({ key: "decide", action: "APPROVE", selector: { kind: "USER", userId: t.o.user.gm } })]), "appraisal.appeal");
    const make = () => ga.makeAppeal(t.actor("ao1"), { appraisalId: a.id, reason: "I would like this looked at again." });
    const first = await make();
    if (!first.ok) throw new Error(first.message);
    expect(await ga.withdrawAppeal(t.actor("ao2"), first.appealId)).toMatchObject({ ok: false });
    t.yes(await ga.withdrawAppeal(t.actor("ao1"), first.appealId));
    const second = await make();
    if (!second.ok) throw new Error(second.message);
    const task = await prisma.workflowTask.findFirstOrThrow({ where: { instance: { subjectId: second.appealId }, status: "PENDING" } });
    expect(await engine.decideTask({ taskId: task.id, organizationId: t.o.organizationId, actorUserId: t.o.user.gm, decision: "REJECT", comment: "The ratings are fair." })).toMatchObject({ ok: true });
    const row = await a.row();
    expect(row.appeals.map((x) => x.status).sort()).toEqual(["NOT_UPHELD", "WITHDRAWN"]);
    expect(row.criteria.map((c) => Number(c.finalRating))).toEqual([3, 3]);
    expect(row.revisions).toHaveLength(0);
  }, 60_000);

  it("a planning stage saves the plan and a follow-up", async () => {
    const t = await ready(linearGraph([stage({ key: "evaluate", action: "EVALUATE" }), stage({ key: "plan", action: "PLAN" }), stage({ key: "ack", action: "ACKNOWLEDGE", selector: SUBJECT })]));
    const a = await t.start("ao1");
    t.yes(await a.act("sup", "evaluate", a.rate(3, 4)));
    // No self-assessment and nobody to set the finals: the evaluation stands.
    expect((await a.row()).criteria.map((c) => Number(c.finalRating))).toEqual([3, 4]);
    expect(await a.act("sup", "plan", { developmentPlan: "Shadow the audit team.", followUpTitle: "Audit skills" })).toMatchObject({ ok: false });
    expect((await a.row()).developmentPlan).toBeNull();
    t.yes(await a.act("sup", "plan", { developmentPlan: "Shadow the audit team.", followUpTitle: "Audit skills", followUpOn: "2099-03-01" }));
    expect((await a.row()).followUps).toMatchObject([{ title: "Audit skills", ownerUserId: t.o.user.sup, doneAt: null }]);
    expect(await a.act("ao1", "ack", t.sign("Ana One"))).toMatchObject({ ok: true });
    expect((await a.row()).stage).toBe("APPROVED");
  }, 60_000);

  it("cancelling closes the workflow, and deleting removes it", async () => {
    const t = await ready();
    const a = await t.start("ao1");
    t.yes(await ga.cancelGoverned(t.actor("adm"), { appraisalId: a.id, reason: "Started by mistake.", title: "2026 appraisal" }));
    expect(await a.row()).toMatchObject({ stage: "CANCELLED" });
    expect(await a.task("evaluate")).toBeNull();
    expect(await ga.cancelGoverned(t.actor("adm"), { appraisalId: a.id, reason: "Again.", title: "x" })).toMatchObject({ ok: false });
    await prisma.$transaction(async (tx) => { await ga.removeAppraisalWorkflows(tx, [a.id]); await tx.performanceAppraisal.delete({ where: { id: a.id } }); });
    expect(await prisma.workflowInstance.count({ where: { subjectId: a.id } })).toBe(0);
  }, 60_000);

  it("a kind can have its own workflow, and nobody is started without one", async () => {
    const t = await ready(null);
    await t.publish(linearGraph([stage({ key: "evaluate", action: "EVALUATE" })]), "appraisal.probation");
    expect(await ga.planStarts(t.o.organizationId, [{ id: t.o.employee.ao1, name: "Ana One" }], "PROBATION")).toMatchObject({ ok: true });
    expect(await ga.planStarts(t.o.organizationId, [{ id: t.o.employee.ao1, name: "Ana One" }], "ANNUAL")).toMatchObject({ ok: false, message: expect.stringContaining("Ana One") });
  }, 60_000);

  it("makes today's route, compares it, switches and goes back without touching leave", async () => {
    const t = await ready(null);
    await prisma.domainSetting.create({ data: { organizationId: t.o.organizationId, settingCode: "workflow.engine", name: "Workflow engine", moduleKey: "hr", dataType: "JSON", value: { leaveMode: "GOVERNANCE" } } });
    const to = (mode: "GOVERNANCE" | "EARLIER", acceptDifferences = false) => activation.switchAppraisals(t.actor("adm"), { to: mode, acceptDifferences, reason: "Agreed with HR." });
    expect(await to("GOVERNANCE")).toMatchObject({ ok: false });
    t.yes(await activation.prepareAppraisals(t.actor("adm")));
    expect(await activation.prepareAppraisals(t.actor("adm"))).toMatchObject({ ok: false });
    const compared = await activation.compareAppraisals(t.o.organizationId);
    expect(compared.routes).toBe(6);
    expect(compared.counts.BLOCKED, JSON.stringify(compared.rows)).toBe(0);
    t.yes(await to("GOVERNANCE", true));
    expect(await ga.appraisalsAreGoverned(t.o.organizationId)).toBe(true);
    t.yes(await to("EARLIER"));
    expect(await ga.appraisalsAreGoverned(t.o.organizationId)).toBe(false);
    expect((await prisma.domainSetting.findFirstOrThrow({ where: { organizationId: t.o.organizationId, settingCode: "workflow.engine" } })).value).toMatchObject({ leaveMode: "GOVERNANCE", appraisalMode: "EARLIER" });
  }, 60_000);
});
