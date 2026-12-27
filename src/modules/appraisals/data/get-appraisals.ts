import "server-only";

import { requestCache } from "@/src/lib/request-memo";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getUserCapabilities, type UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  actionsFor,
  holdsRouteStep,
  isAppraisalStage,
  ratingVisibility,
  rolesFor,
  waitingOn,
  type AppraisalAction,
  type AppraisalStageValue,
  type FlowFacts,
  type ViewerRole,
} from "@/src/modules/appraisals/lib/appraisal-flow";
import {
  bandFor,
  isBand,
  isGapFlagged,
  parseRatingLabels,
  scoresByDepartment,
  type Band,
  type DepartmentScoreRow,
  type RatingLabel,
} from "@/src/modules/appraisals/lib/appraisal-scoring";
import { appealProblem, governedVisibility, isMainEvaluation, listAction, PART_ACTION, partOf, type AppraisalPart } from "@/src/modules/appraisals/lib/appraisal-governed";
import { APPEAL, APPRAISAL } from "@/src/modules/appraisals/services/appraisal-subject";
import { isShared, obj, type RevisionSnapshot } from "@/src/modules/appraisals/services/appraisal-work";
import { appealWorkflow } from "@/src/modules/appraisals/services/governed-appraisals";
import { assignablePeople } from "@/src/modules/governance/data/exceptions";
import { getGovernedRequest, listGovernedTasks, type GovernedRequest, type GovernedTask } from "@/src/modules/governance/data/my-tasks";
import type { WorkflowGraph } from "@/src/modules/governance/lib/model";
import { parseApprovalRoute, type ApprovalRoute } from "@/src/modules/appraisals/services/appraisal-routing";
import { isStaffMember, staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export const APPRAISAL_HR_PERMISSION = "people.manage";

const num = (v: Prisma.Decimal | number | null | undefined): number | null => (v == null ? null : Number(v));
const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
const day = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);

export function personName(p: { firstName: string; lastName: string; preferredName?: string | null } | null | undefined): string {
  if (!p) return "";
  return `${(p.preferredName || p.firstName).trim()} ${p.lastName.trim()}`;
}

/** Everything the flow and access rules need, from one row. */
export const appraisalAccessSelect = {
  id: true,
  employeeId: true,
  supervisorUserId: true,
  stage: true,
  roundId: true,
  approvalRoute: true,
  employeeSubmittedAt: true,
  supervisorSubmittedAt: true,
  queryRaisedAt: true,
  queryAnsweredAt: true,
  employeeAcknowledgedAt: true,
  supervisorSignedAt: true,
  updatedAt: true,
  governed: true,
  kind: true,
  employeeAcceptedAt: true,
  overallScore: true,
  employee: { select: { organizationId: true, workforceCategory: true, isArchived: true } },
} satisfies Prisma.PerformanceAppraisalSelect;

export type AppraisalAccessRow = Prisma.PerformanceAppraisalGetPayload<{ select: typeof appraisalAccessSelect }>;

export function flowFacts(row: AppraisalAccessRow): FlowFacts | null {
  if (!isAppraisalStage(row.stage)) return null;
  return {
    stage: row.stage,
    employeeId: row.employeeId,
    supervisorUserId: row.supervisorUserId,
    employeeSubmitted: Boolean(row.employeeSubmittedAt),
    supervisorSubmitted: Boolean(row.supervisorSubmittedAt),
    queryRaised: Boolean(row.queryRaisedAt),
    queryAnswered: Boolean(row.queryAnsweredAt),
    employeeSigned: Boolean(row.employeeAcknowledgedAt),
    supervisorSigned: Boolean(row.supervisorSignedAt),
  };
}

// ---------------------------------------------------------------- on a Workflow Studio route

/** The viewer's part, now and before, in appraisals and their appeals. */
type GovernedParts = {
  /** Open stages by appraisal. */
  tasks: Map<string, GovernedTask[]>;
  /** An appeal of this appraisal is waiting for the viewer. */
  appeals: Set<string>;
  /** Appraisals the viewer has already done something on. */
  decided: Set<string>;
};

async function governedParts(capabilities: UserCapabilities, organizationId: string, only?: { appraisalId: string; appealIds: string[] }): Promise<GovernedParts> {
  const viewer = { userId: capabilities.userId, organizationId, permissions: capabilities.permissions };
  const [open, decisions] = await Promise.all([
    only ? listGovernedTasks(viewer, "mine", [only.appraisalId, ...only.appealIds]) : listGovernedTasks(viewer, "mine"),
    prisma.workflowDecision.findMany({ where: { actorUserId: capabilities.userId, instance: { organizationId, subjectType: { in: [APPRAISAL, APPEAL] }, ...(only ? { subjectId: { in: [only.appraisalId, ...only.appealIds] } } : {}) } }, select: { instance: { select: { subjectType: true, subjectId: true } } } }),
  ]);
  const appealIds = [...open, ...decisions.map((d) => d.instance)].filter((x) => x.subjectType === APPEAL).map((x) => x.subjectId);
  const appeals = new Map((appealIds.length ? await prisma.appraisalAppeal.findMany({ where: { id: { in: appealIds } }, select: { id: true, appraisalId: true } }) : []).map((a) => [a.id, a.appraisalId]));
  const tasks = new Map<string, GovernedTask[]>();
  for (const t of open) if (t.subjectType === APPRAISAL) tasks.set(t.subjectId, [...(tasks.get(t.subjectId) ?? []), t]);
  return {
    tasks,
    appeals: new Set(open.flatMap((t) => (t.subjectType === APPEAL ? (appeals.get(t.subjectId) ?? []) : []))),
    decided: new Set(decisions.flatMap(({ instance: i }) => (i.subjectType === APPEAL ? (appeals.get(i.subjectId) ?? []) : i.subjectId))),
  };
}

function governedRoles(capabilities: UserCapabilities, row: AppraisalAccessRow, parts: GovernedParts): ViewerRole[] {
  const roles = viewerRoles(capabilities, { ...row, approvalRoute: null });
  // Nobody has another part in their own appraisal.
  if (roles.includes("employee")) return ["employee"];
  return parts.tasks.has(row.id) || parts.appeals.has(row.id) || parts.decided.has(row.id) ? [...roles, "reviewer"] : roles;
}

const unanswered = (row: Pick<AppraisalAccessRow, "queryRaisedAt" | "queryAnsweredAt">) => row.queryRaisedAt != null && row.queryAnsweredAt == null;
const HR_TOOLS: readonly AppraisalAction[] = ["CHANGE_SUPERVISOR", "CANCEL", "DELETE"];
/** The ratings can be compared: the engine works out a first overall score at that moment. */
const bothIn = (row: AppraisalAccessRow) => row.supervisorSubmittedAt != null && (row.overallScore != null || row.stage !== "RATING");

/** The viewer's roles on one appraisal (empty: they may not see it). */
export function viewerRoles(capabilities: UserCapabilities, row: { employeeId: string; supervisorUserId: string | null; approvalRoute: unknown }): ViewerRole[] {
  const route = parseApprovalRoute(row.approvalRoute);
  const viewer = { userId: capabilities.userId, permissions: capabilities.permissions };
  return rolesFor(
    {
      userId: capabilities.userId,
      employeeId: capabilities.employeeId,
      isHr: capabilities.permissions.includes(APPRAISAL_HR_PERMISSION),
      isHrReviewer: holdsRouteStep(route?.hr, viewer),
      isFinalApprover: holdsRouteStep(route?.final, viewer),
    },
    row,
  );
}

/**
 * One round appraisal and the viewer's roles, or null when it does not exist,
 * is not a round appraisal, belongs to a Board member or another organisation,
 * or the viewer may not see it (confidential).
 */
export async function loadAppraisalAccess(appraisalId: string, capabilities: UserCapabilities) {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const row = await prisma.performanceAppraisal.findUnique({ where: { id: appraisalId }, select: appraisalAccessSelect });
  if (!row || row.employee.organizationId !== organizationId || !isStaffMember(row.employee.workforceCategory)) return null;
  const facts = flowFacts(row);
  if (!facts) return null;
  const appealIds = row.governed ? (await prisma.appraisalAppeal.findMany({ where: { appraisalId: row.id }, select: { id: true } })).map((a) => a.id) : [];
  const roles = row.governed ? governedRoles(capabilities, row, await governedParts(capabilities, organizationId, { appraisalId: row.id, appealIds })) : viewerRoles(capabilities, row);
  if (roles.length === 0) return null;
  return { row, facts, roles, organizationId, appealIds };
}

export type CriterionView = {
  id: string;
  section: string;
  sectionWeight: number;
  prompt: string;
  guidance: string | null;
  weight: number;
  allowComment: boolean;
  employeeRating: number | null;
  employeeComment: string | null;
  supervisorRating: number | null;
  supervisorComment: string | null;
  suggestedRating: number | null;
  finalRating: number | null;
  gapFlagged: boolean;
};

/** What a Workflow Studio route adds to the page. */
export type GovernedView = {
  workflow: GovernedRequest;
  people: { id: string; name: string }[];
  /** The viewer's open stage. */
  act: (NonNullable<GovernedRequest["act"]> & { part: AppraisalPart; /** They write the supervisor's own comments and plan. */ asSupervisor: boolean }) | null;
  myReview: { ratings: Record<string, { rating: number | null; comment: string | null }>; comment: string | null } | null;
  hasSelf: boolean;
  reviews: { id: string; stage: string; by: string | null; at: string; comment: string | null; ratings: Record<string, { rating: number | null; comment: string | null }> }[];
  revisions: { id: string; revision: number; reason: string; note: string | null; by: string | null; at: string; score: number | null; snapshot: RevisionSnapshot }[];
  followUps: { id: string; title: string; dueOn: string; with: string | null; done: { at: string; by: string | null; note: string | null } | null; mayFinish: boolean }[];
  appeal: {
    /** The employee may appeal until this moment. */
    openUntil: string | null;
    list: { id: string; status: string; reason: string; at: string; outcome: string | null; decidedAt: string | null; decidedBy: string | null; mayWithdraw: boolean; workflow: GovernedRequest | null; proposed: Record<string, number | null> | null }[];
  };
};

export type AppraisalDetail = {
  id: string;
  /** Null on the earlier process. */
  governed: GovernedView | null;
  kind: string | null;
  title: string;
  stage: AppraisalStageValue;
  waitingOn: string;
  roles: ViewerRole[];
  actions: AppraisalAction[];
  visibility: { employeeRatings: boolean; supervisorRatings: boolean; finalRatings: boolean };
  updatedAt: string;
  periodStart: string;
  periodEnd: string;
  selfDueDate: string | null;
  supervisorDueDate: string | null;
  completeByDate: string | null;
  round: { id: string; title: string } | null;
  employee: { id: string; name: string; firstName: string; lastName: string; preferredName: string | null; middleName: string | null; number: string; department: string | null; position: string | null };
  supervisor: { userId: string; name: string; source: string | null; overrideReason: string | null } | null;
  supervisorSignature: { firstName: string; lastName: string; preferredName: string | null; middleName: string | null } | null;
  ratingLabels: RatingLabel[];
  requireCommentAtExtremes: boolean;
  criteria: CriterionView[];
  employeeSubmittedAt: string | null;
  supervisorSubmittedAt: string | null;
  finalisedAt: string | null;
  overall: { score: number; band: Band } | null;
  supervisorComments: string | null;
  developmentPlan: string | null;
  nextPeriodGoals: string | null;
  employeeAcceptedAt: string | null;
  query: { reason: string; raisedAt: string; outcome: string | null; response: string | null; answeredAt: string | null } | null;
  employeeSigned: { name: string | null; at: string } | null;
  employeeComments: string | null;
  supervisorSigned: { name: string | null; at: string } | null;
  route: ApprovalRoute | null;
  hrReview: { at: string; by: string | null; comment: string | null } | null;
  gmApproval: { at: string; by: string | null; comment: string | null } | null;
  returned: { at: string; reason: string | null } | null;
  lockedAt: string | null;
  cancelled: { at: string; reason: string | null } | null;
  /** Candidates when HR changes the supervisor. */
  supervisorOptions: { userId: string; name: string; position: string | null }[];
};

const detailSelect = {
  ...appraisalAccessSelect,
  title: true,
  periodStart: true,
  periodEnd: true,
  selfDueDate: true,
  supervisorDueDate: true,
  ratingLabels: true,
  supervisorSource: true,
  supervisorOverrideReason: true,
  finalisedAt: true,
  overallBand: true,
  appealUntil: true,
  supervisorComments: true,
  developmentPlan: true,
  nextPeriodGoals: true,
  queryReason: true,
  queryOutcome: true,
  queryResponse: true,
  employeeSignedName: true,
  employeeComments: true,
  supervisorSignedName: true,
  hrReviewedAt: true,
  hrReviewedByUserId: true,
  hrComment: true,
  gmApprovedAt: true,
  gmApprovedByUserId: true,
  gmComment: true,
  returnedAt: true,
  returnedReason: true,
  lockedAt: true,
  cancelledAt: true,
  cancelReason: true,
  round: { select: { id: true, title: true, completeByDate: true } },
  template: { select: { requireCommentAtExtremes: true } },
  employee: {
    select: {
      organizationId: true,
      workforceCategory: true,
      isArchived: true,
      id: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      middleName: true,
      employeeNumber: true,
      department: { select: { name: true } },
      position: { select: { title: true } },
    },
  },
  supervisor: { select: { id: true, firstName: true, lastName: true, employee: { select: { firstName: true, lastName: true, preferredName: true, middleName: true } } } },
  criteria: {
    orderBy: [{ sectionSortOrder: "asc" }, { sortOrder: "asc" }],
    select: {
      id: true,
      title: true,
      description: true,
      weight: true,
      sectionTitle: true,
      sectionWeight: true,
      allowComment: true,
      employeeRating: true,
      employeeComments: true,
      supervisorRating: true,
      supervisorComments: true,
      suggestedRating: true,
      finalRating: true,
    },
  },
} satisfies Prisma.PerformanceAppraisalSelect;

type DetailRow = Prisma.PerformanceAppraisalGetPayload<{ select: typeof detailSelect }>;

async function userNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  if (!list.length) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, firstName: true, lastName: true } });
  return new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
}

/** Active staff with a login who could supervise (HR override list). */
export async function supervisorCandidates(organizationId: string, excludeEmployeeId: string) {
  const rows = await prisma.employee.findMany({
    where: { organizationId, isArchived: false, id: { not: excludeEmployeeId }, user: { isActive: true }, ...staffOnlyEmployeeWhere() },
    select: { firstName: true, lastName: true, preferredName: true, position: { select: { title: true } }, user: { select: { id: true } } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return rows.filter((r) => r.user).map((r) => ({ userId: r.user!.id, name: personName(r), position: r.position?.title ?? null }));
}

async function governedView(row: DetailRow, access: { roles: ViewerRole[]; organizationId: string }, capabilities: UserCapabilities) {
  const { roles, organizationId } = access;
  const viewer = { userId: capabilities.userId, organizationId, permissions: capabilities.permissions };
  const own = roles.includes("employee"), hr = roles.includes("hr");
  const [workflow, instance, reviewRows, revisionRows, followRows, appealRows] = await Promise.all([
    getGovernedRequest(viewer, APPRAISAL, row.id, hr, { hideReviewers: true }),
    prisma.workflowInstance.findFirst({ where: { subjectType: APPRAISAL, subjectId: row.id, organizationId, engineVersion: 2 }, select: { definition: { select: { graph: true } }, tasks: { where: { status: "PENDING" }, select: { id: true, stageKey: true, assigneeUserId: true } } } }),
    prisma.appraisalReview.findMany({ where: { appraisalId: row.id }, orderBy: { createdAt: "asc" } }),
    prisma.appraisalRevision.findMany({ where: { appraisalId: row.id }, orderBy: { revision: "desc" } }),
    prisma.appraisalFollowUp.findMany({ where: { appraisalId: row.id }, orderBy: [{ dueOn: "asc" }, { createdAt: "asc" }] }),
    prisma.appraisalAppeal.findMany({ where: { appraisalId: row.id }, orderBy: { createdAt: "desc" } }),
  ]);
  if (!workflow || !instance) return null;
  const graph = instance.definition.graph as unknown as WorkflowGraph;
  const mine = new Set((await listGovernedTasks(viewer, "mine", [row.id])).map((t) => t.taskId));
  const facts = { supervisorUserId: row.supervisorUserId, unanswered: unanswered(row) };
  const parts = instance.tasks.filter((t) => mine.has(t.id)).flatMap((t) => { const stage = graph.stages.find((s) => s.key === t.stageKey); return stage ? [{ taskId: t.id, assigneeUserId: t.assigneeUserId, stage, part: partOf(stage, graph, t.assigneeUserId, facts) }] : []; });
  const at = parts.find((p) => p.taskId === workflow.act?.taskId);
  const visibility = governedVisibility({
    own, parts: parts.map((p) => p.part), supervisor: roles.includes("supervisor"), bothIn: bothIn(row),
    shared: isShared(row) || (own && parts.some((p) => p.part === "RESPOND" || p.part === "SIGN_EMPLOYEE")),
    privateChecks: graph.stages.some((s) => s.privateNotes && (s.action === "MODERATE" || (s.action === "EVALUATE" && !isMainEvaluation(graph, s.key)))),
  });
  const waiting = workflow.stages.filter((s) => s.status === "CURRENT" || s.status === "HELD");
  const names = await userNames([...reviewRows.map((r) => r.reviewerUserId), ...revisionRows.map((r) => r.createdByUserId), ...followRows.flatMap((f) => [f.ownerUserId, f.doneByUserId]), ...appealRows.map((a) => a.decidedByUserId)]);
  const name = (id: string | null) => names.get(id ?? "") ?? null;
  // Reviews on a private stage are for HR, their writer and whoever is deciding now.
  const privateKeys = new Set(graph.stages.filter((s) => s.privateNotes).map((s) => s.key));
  const seesPrivate = hr || parts.length > 0;
  const ratingsOf = (value: unknown) => obj(value) as Record<string, { rating: number | null; comment: string | null }>;
  const draft = at?.part === "REVIEWER" ? reviewRows.find((r) => r.reviewerUserId === capabilities.userId && r.stageKey === at.stage.key) : undefined;
  const openUntil = own && row.appealUntil && !appealProblem({ stage: row.stage, appealUntil: row.appealUntil, appeals: appealRows }, new Date()) && (await appealWorkflow(organizationId, row.employeeId)) ? row.appealUntil.toISOString() : null;
  const seesAppeals = own || hr || roles.includes("reviewer");
  const view: GovernedView = {
    workflow,
    people: hr ? await assignablePeople(organizationId) : [],
    act: workflow.act && at ? { ...workflow.act, part: at.part, asSupervisor: at.assigneeUserId != null && at.assigneeUserId === row.supervisorUserId } : null,
    myReview: draft ? { ratings: ratingsOf(draft.ratings), comment: draft.comment } : null,
    hasSelf: row.employeeSubmittedAt != null || graph.stages.some((s) => s.action === "SELF_ASSESS"),
    reviews: reviewRows
      .filter((r) => r.submittedAt && (r.reviewerUserId === capabilities.userId || (visibility.reviews && (!privateKeys.has(r.stageKey) || seesPrivate))))
      .map((r) => ({ id: r.id, stage: r.stageName, by: name(r.reviewerUserId), at: r.submittedAt!.toISOString(), comment: r.comment, ratings: ratingsOf(r.ratings) })),
    revisions: revisionRows.flatMap((r) => {
      const snapshot = r.snapshot as unknown as RevisionSnapshot;
      // Nobody still rating sees earlier ratings, and the employee sees only versions they had already seen.
      if (own ? !snapshot.shared : !visibility.finalRatings) return [];
      return [{ id: r.id, revision: r.revision, reason: r.reason, note: own && r.reason !== "APPEAL" ? null : r.note, by: own ? null : name(r.createdByUserId), at: r.createdAt.toISOString(), score: num(r.overallScore), snapshot: { ...snapshot, reviews: [] } }];
    }),
    followUps: visibility.finalRatings ? followRows.map((f) => ({ id: f.id, title: f.title, dueOn: day(f.dueOn)!, with: name(f.ownerUserId), done: f.doneAt ? { at: f.doneAt.toISOString(), by: name(f.doneByUserId), note: f.doneNote } : null, mayFinish: !f.doneAt && !own && (hr || f.ownerUserId === capabilities.userId) })) : [],
    appeal: {
      openUntil,
      list: !seesAppeals ? [] : await Promise.all(appealRows.map(async (a) => {
        const route = await getGovernedRequest(viewer, APPEAL, a.id, hr, { hideReviewers: true });
        return { id: a.id, status: a.status, reason: a.reason, at: a.createdAt.toISOString(), outcome: a.outcomeComment, decidedAt: iso(a.decidedAt), decidedBy: name(a.decidedByUserId), mayWithdraw: own && a.status === "PENDING", workflow: route, proposed: !own && a.proposedRatings && (hr || route?.act) ? (obj(a.proposedRatings) as Record<string, number | null>) : null };
      })),
    },
  };
  const facts2 = flowFacts(row)!;
  return {
    view, visibility,
    actions: [...parts.map((p) => PART_ACTION[p.part]), ...actionsFor(roles, facts2).filter((a) => HR_TOOLS.includes(a))],
    waitingOn: row.stage === "APPROVED" || row.stage === "CANCELLED" ? waitingOn(facts2) : waiting.length ? `${waiting.some((s) => s.status === "HELD") ? "On hold at" : "Now at"} ${new Intl.ListFormat("en-GB").format(waiting.map((s) => s.name))}` : waitingOn(facts2),
  };
}

export async function getAppraisalDetail(appraisalId: string, capabilities: UserCapabilities): Promise<AppraisalDetail | null> {
  const access = await loadAppraisalAccess(appraisalId, capabilities);
  if (!access) return null;
  const row = await prisma.performanceAppraisal.findUnique({ where: { id: appraisalId }, select: detailSelect });
  if (!row) return null;
  const { facts, roles } = access;
  const governed = row.governed ? await governedView(row, access, capabilities) : null;
  if (row.governed && !governed) return null;
  const visibility = governed?.visibility ?? ratingVisibility(roles, facts);
  const actions = governed?.actions ?? actionsFor(roles, facts);
  const own = roles.includes("employee");
  const names = await userNames([row.hrReviewedByUserId, row.gmApprovedByUserId]);
  const showOverall = visibility.finalRatings && row.overallScore != null;
  const score = num(row.overallScore);
  const supEmployee = row.supervisor?.employee ?? null;

  return {
    id: row.id,
    governed: governed?.view ?? null,
    kind: row.kind,
    title: row.title,
    stage: facts.stage,
    waitingOn: governed?.waitingOn ?? waitingOn(facts),
    roles,
    actions,
    visibility: { employeeRatings: visibility.employeeRatings, supervisorRatings: visibility.supervisorRatings, finalRatings: visibility.finalRatings },
    updatedAt: row.updatedAt.toISOString(),
    periodStart: day(row.periodStart)!,
    periodEnd: day(row.periodEnd)!,
    selfDueDate: day(row.selfDueDate),
    supervisorDueDate: day(row.supervisorDueDate),
    completeByDate: day(row.round?.completeByDate),
    round: row.round ? { id: row.round.id, title: row.round.title } : null,
    employee: {
      id: row.employee.id,
      name: personName(row.employee),
      firstName: row.employee.firstName,
      lastName: row.employee.lastName,
      preferredName: row.employee.preferredName,
      middleName: row.employee.middleName,
      number: row.employee.employeeNumber,
      department: row.employee.department?.name ?? null,
      position: row.employee.position?.title ?? null,
    },
    supervisor: row.supervisor
      ? {
          userId: row.supervisor.id,
          name: supEmployee ? personName(supEmployee) : `${row.supervisor.firstName} ${row.supervisor.lastName}`.trim(),
          source: row.supervisorSource,
          overrideReason: roles.includes("hr") ? row.supervisorOverrideReason : null,
        }
      : null,
    supervisorSignature: row.supervisor
      ? supEmployee
        ? { firstName: supEmployee.firstName, lastName: supEmployee.lastName, preferredName: supEmployee.preferredName, middleName: supEmployee.middleName }
        : { firstName: row.supervisor.firstName, lastName: row.supervisor.lastName, preferredName: null, middleName: null }
      : null,
    ratingLabels: parseRatingLabels(row.ratingLabels),
    requireCommentAtExtremes: row.template?.requireCommentAtExtremes ?? true,
    criteria: row.criteria.map((c) => {
      const employeeRating = visibility.employeeRatings ? num(c.employeeRating) : null;
      const supervisorRating = visibility.supervisorRatings ? num(c.supervisorRating) : null;
      return {
        id: c.id,
        section: c.sectionTitle ?? "Questions",
        sectionWeight: num(c.sectionWeight) ?? 1,
        prompt: c.title,
        guidance: c.description,
        weight: num(c.weight) ?? 1,
        allowComment: c.allowComment,
        employeeRating,
        employeeComment: visibility.employeeRatings ? c.employeeComments : null,
        supervisorRating,
        supervisorComment: visibility.supervisorRatings ? c.supervisorComments : null,
        suggestedRating: visibility.finalRatings ? num(c.suggestedRating) : null,
        finalRating: visibility.finalRatings ? num(c.finalRating) : null,
        gapFlagged: employeeRating != null && supervisorRating != null && isGapFlagged(supervisorRating, employeeRating),
      };
    }),
    employeeSubmittedAt: iso(row.employeeSubmittedAt),
    supervisorSubmittedAt: iso(row.supervisorSubmittedAt),
    finalisedAt: iso(row.finalisedAt),
    overall: showOverall && score != null ? { score, band: isBand(row.overallBand) ? row.overallBand : bandFor(score) } : null,
    supervisorComments: visibility.finalRatings ? row.supervisorComments : null,
    developmentPlan: visibility.finalRatings ? row.developmentPlan : null,
    nextPeriodGoals: visibility.finalRatings ? row.nextPeriodGoals : null,
    employeeAcceptedAt: iso(row.employeeAcceptedAt),
    query: row.queryRaisedAt
      ? { reason: row.queryReason ?? "", raisedAt: row.queryRaisedAt.toISOString(), outcome: row.queryOutcome, response: row.queryResponse, answeredAt: iso(row.queryAnsweredAt) }
      : null,
    employeeSigned: row.employeeAcknowledgedAt ? { name: row.employeeSignedName, at: row.employeeAcknowledgedAt.toISOString() } : null,
    employeeComments: row.employeeAcknowledgedAt ? row.employeeComments : null,
    supervisorSigned: row.supervisorSignedAt ? { name: row.supervisorSignedName, at: row.supervisorSignedAt.toISOString() } : null,
    route: parseApprovalRoute(row.approvalRoute),
    hrReview: row.hrReviewedAt ? { at: row.hrReviewedAt.toISOString(), by: names.get(row.hrReviewedByUserId ?? "") ?? null, comment: row.hrComment } : null,
    gmApproval: row.gmApprovedAt ? { at: row.gmApprovedAt.toISOString(), by: names.get(row.gmApprovedByUserId ?? "") ?? null, comment: row.gmComment } : null,
    returned: row.returnedAt ? { at: row.returnedAt.toISOString(), reason: governed && own ? null : row.returnedReason } : null,
    lockedAt: iso(row.lockedAt),
    cancelled: row.cancelledAt ? { at: row.cancelledAt.toISOString(), reason: row.cancelReason } : null,
    supervisorOptions: actions.includes("CHANGE_SUPERVISOR") ? await supervisorCandidates(access.organizationId, row.employeeId) : [],
  };
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

export type AppraisalListItem = {
  id: string;
  title: string;
  employeeName: string;
  employeeNumber: string;
  department: string | null;
  supervisorName: string | null;
  stage: AppraisalStageValue;
  waitingOn: string;
  myActions: AppraisalAction[];
  /** The viewer's open stage on a Workflow Studio route. */
  taskId?: string;
  dueDate: string | null;
  overall: { score: number; band: Band } | null;
  roles: ViewerRole[];
};

const listSelect = {
  ...appraisalAccessSelect,
  title: true,
  selfDueDate: true,
  supervisorDueDate: true,
  overallBand: true,
  round: { select: { completeByDate: true } },
  employee: {
    select: {
      organizationId: true,
      workforceCategory: true,
      isArchived: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      employeeNumber: true,
      department: { select: { name: true } },
    },
  },
  supervisor: { select: { firstName: true, lastName: true } },
} satisfies Prisma.PerformanceAppraisalSelect;

type ListRow = Prisma.PerformanceAppraisalGetPayload<{ select: typeof listSelect }>;

function dueFor(row: ListRow, facts: FlowFacts, actions: AppraisalAction[]): string | null {
  if (actions.includes("SELF_RATE")) return day(row.selfDueDate);
  if (actions.includes("REVIEWER_RATE") || actions.includes("SUPERVISOR_RATE") || actions.includes("FINALISE")) return day(row.supervisorDueDate);
  if (facts.stage === "RATING") return day(row.supervisorDueDate);
  return day(row.round?.completeByDate);
}

/** Where each governed appraisal is, by the names of its open stages. */
async function openStages(rows: ListRow[]): Promise<Map<string, string>> {
  const ids = rows.filter((r) => r.governed && r.stage !== "APPROVED" && r.stage !== "CANCELLED").map((r) => r.id);
  if (!ids.length) return new Map();
  const open = await prisma.workflowTask.findMany({ where: { status: { in: ["PENDING", "HELD"] }, instance: { subjectType: APPRAISAL, subjectId: { in: ids } } }, orderBy: { sequence: "asc" }, select: { label: true, status: true, instance: { select: { subjectId: true } } } });
  const by = new Map<string, typeof open>();
  for (const t of open) by.set(t.instance.subjectId, [...(by.get(t.instance.subjectId) ?? []), t]);
  return new Map([...by].map(([id, list]) => [id, `${list.some((t) => t.status === "HELD") ? "On hold at" : "Now at"} ${new Intl.ListFormat("en-GB").format([...new Set(list.map((t) => t.label ?? "a stage"))])}`]));
}

function toListItem(row: ListRow, capabilities: UserCapabilities, parts: GovernedParts, at: Map<string, string>): AppraisalListItem | null {
  const facts = flowFacts(row);
  if (!facts) return null;
  const roles = row.governed ? governedRoles(capabilities, row, parts) : viewerRoles(capabilities, row);
  if (roles.length === 0) return null;
  const tasks = row.governed ? (parts.tasks.get(row.id) ?? []) : [];
  const part = { supervisorUserId: row.supervisorUserId, unanswered: unanswered(row) };
  const actions = row.governed
    ? [...tasks.map((t) => listAction({ action: t.action, own: t.capacity === "EMPLOYEE", assigneeUserId: t.assigneeUserId }, part)), ...(parts.appeals.has(row.id) ? ["DECIDE_APPEAL" as const] : []), ...actionsFor(roles, facts).filter((a) => HR_TOOLS.includes(a))]
    : actionsFor(roles, facts);
  // Nobody still rating sees a score, and the employee sees it once it is shared with them.
  const visibility = row.governed
    ? { finalRatings: roles.includes("employee") ? isShared(row) || actions.includes("RESPOND") || actions.includes("EMPLOYEE_SIGN") : bothIn(row) && !actions.includes("REVIEWER_RATE") && !actions.includes("SUPERVISOR_RATE") }
    : ratingVisibility(roles, facts);
  const score = num(row.overallScore);
  return {
    id: row.id,
    title: row.title,
    employeeName: personName(row.employee),
    employeeNumber: row.employee.employeeNumber,
    department: row.employee.department?.name ?? null,
    supervisorName: row.supervisor ? `${row.supervisor.firstName} ${row.supervisor.lastName}`.trim() : null,
    stage: facts.stage,
    waitingOn: at.get(row.id) ?? waitingOn(facts),
    myActions: actions,
    ...(tasks[0] ? { taskId: tasks[0].taskId } : {}),
    dueDate: dueFor(row, facts, actions),
    overall: visibility.finalRatings && score != null ? { score, band: isBand(row.overallBand) ? row.overallBand : bandFor(score) } : null,
    roles,
  };
}

/** Round appraisals the viewer is part of (theirs, as supervisor, or on the HR / GM route). */
export const getMyAppraisals = requestCache(async function getMyAppraisals() {
  const [capabilities, organizationId] = await Promise.all([getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities || !organizationId) return null;
  const isHr = capabilities.permissions.includes(APPRAISAL_HR_PERMISSION);
  const orFilters: Prisma.PerformanceAppraisalWhereInput[] = [{ supervisorUserId: capabilities.userId }];
  if (capabilities.employeeId) orFilters.push({ employeeId: capabilities.employeeId });
  // Route steps go to a named person or a permission pool: those live in JSON,
  // so the GM / HR-review stages are filtered after loading.
  orFilters.push({ stage: { in: ["HR_REVIEW", "GM_APPROVAL"] } });
  const parts = await governedParts(capabilities, organizationId);
  orFilters.push({ id: { in: [...new Set([...parts.tasks.keys(), ...parts.appeals, ...parts.decided])] } });
  const rows = await prisma.performanceAppraisal.findMany({
    where: {
      stage: { not: null },
      employee: { organizationId, ...staffOnlyEmployeeWhere() },
      ...(isHr ? {} : { OR: orFilters }),
    },
    select: listSelect,
    orderBy: [{ updatedAt: "desc" }],
    take: 500,
  });
  const at = await openStages(rows);
  const items = rows.map((r) => toListItem(r, capabilities, parts, at)).filter((v): v is AppraisalListItem => v !== null);
  return {
    capabilities,
    isHr,
    mine: items.filter((i) => i.roles.includes("employee")),
    toAct: items.filter((i) => !i.roles.includes("employee") && i.myActions.some((a) => a !== "CHANGE_SUPERVISOR" && a !== "CANCEL")),
    asSupervisor: items.filter((i) => i.roles.includes("supervisor")),
    approvals: items.filter((i) => i.roles.includes("reviewer") || (i.roles.includes("gm") || i.roles.includes("hr_reviewer")) && (i.stage === "HR_REVIEW" || i.stage === "GM_APPROVAL" || i.stage === "APPROVED")),
  };
});

// ---------------------------------------------------------------------------
// HR: templates, rounds, report
// ---------------------------------------------------------------------------

export type TemplateSummary = { id: string; name: string; status: string; sections: number; questions: number; rounds: number; updatedAt: string };

export async function getTemplates(organizationId: string): Promise<TemplateSummary[]> {
  const rows = await prisma.appraisalTemplate.findMany({
    where: { organizationId },
    orderBy: [{ status: "asc" }, { name: "asc" }],
    select: { id: true, name: true, status: true, updatedAt: true, _count: { select: { rounds: true } }, sections: { select: { _count: { select: { questions: true } } } } },
  });
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    status: t.status,
    sections: t.sections.length,
    questions: t.sections.reduce((sum, s) => sum + s._count.questions, 0),
    rounds: t._count.rounds,
    updatedAt: t.updatedAt.toISOString(),
  }));
}

export async function getTemplateForEdit(organizationId: string, templateId: string) {
  const t = await prisma.appraisalTemplate.findFirst({
    where: { id: templateId, organizationId },
    select: {
      id: true,
      name: true,
      description: true,
      status: true,
      ratingLabels: true,
      requireCommentAtExtremes: true,
      appealDays: true,
      _count: { select: { rounds: true } },
      sections: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          title: true,
          description: true,
          weight: true,
          questions: { orderBy: { sortOrder: "asc" }, select: { id: true, prompt: true, guidance: true, weight: true, allowComment: true } },
        },
      },
    },
  });
  if (!t) return null;
  return {
    id: t.id,
    status: t.status,
    rounds: t._count.rounds,
    input: {
      name: t.name,
      description: t.description ?? "",
      requireCommentAtExtremes: t.requireCommentAtExtremes,
      appealDays: t.appealDays,
      ratingLabels: parseRatingLabels(t.ratingLabels),
      sections: t.sections.map((s) => ({
        id: s.id,
        title: s.title,
        description: s.description ?? "",
        weight: Number(s.weight),
        questions: s.questions.map((q) => ({ id: q.id, prompt: q.prompt, guidance: q.guidance ?? "", weight: Number(q.weight), allowComment: q.allowComment })),
      })),
    },
  };
}

export type RoundSummary = {
  id: string;
  title: string;
  status: string;
  template: string;
  periodStart: string;
  periodEnd: string;
  selfDueDate: string;
  supervisorDueDate: string;
  completeByDate: string | null;
  audience: string;
  total: number;
  approved: number;
  byStage: Partial<Record<AppraisalStageValue, number>>;
  /** Names of the people appraised in the round, A–Z. */
  employees: string[];
};

export async function getRounds(organizationId: string): Promise<RoundSummary[]> {
  const rows = await prisma.appraisalRound.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      status: true,
      periodStart: true,
      periodEnd: true,
      selfDueDate: true,
      supervisorDueDate: true,
      completeByDate: true,
      audience: true,
      template: { select: { name: true } },
      appraisals: {
        where: { employee: staffOnlyEmployeeWhere() },
        select: { stage: true, employee: { select: { firstName: true, lastName: true, preferredName: true } } },
      },
    },
  });
  return rows.map((r) => {
    const byStage: Partial<Record<AppraisalStageValue, number>> = {};
    for (const a of r.appraisals) if (isAppraisalStage(a.stage)) byStage[a.stage] = (byStage[a.stage] ?? 0) + 1;
    return {
      id: r.id,
      title: r.title,
      status: r.status,
      template: r.template.name,
      periodStart: day(r.periodStart)!,
      periodEnd: day(r.periodEnd)!,
      selfDueDate: day(r.selfDueDate)!,
      supervisorDueDate: day(r.supervisorDueDate)!,
      completeByDate: day(r.completeByDate),
      audience: r.audience,
      total: r.appraisals.length,
      approved: byStage.APPROVED ?? 0,
      byStage,
      employees: r.appraisals.map((a) => personName(a.employee)).sort((a, b) => a.localeCompare(b)),
    };
  });
}

export async function getRoundDetail(organizationId: string, roundId: string, capabilities: UserCapabilities) {
  const round = await prisma.appraisalRound.findFirst({
    where: { id: roundId, organizationId },
    select: {
      id: true,
      title: true,
      status: true,
      periodStart: true,
      periodEnd: true,
      selfDueDate: true,
      supervisorDueDate: true,
      completeByDate: true,
      audience: true,
      createdAt: true,
      template: { select: { id: true, name: true } },
    },
  });
  if (!round) return null;
  const rows = await prisma.performanceAppraisal.findMany({
    where: { roundId, employee: { organizationId, ...staffOnlyEmployeeWhere() } },
    select: listSelect,
    orderBy: [{ employee: { lastName: "asc" } }, { employee: { firstName: "asc" } }],
  });
  const [parts, at] = await Promise.all([governedParts(capabilities, organizationId), openStages(rows)]);
  const items = rows.map((r) => toListItem(r, capabilities, parts, at)).filter((v): v is AppraisalListItem => v !== null);
  return {
    id: round.id,
    title: round.title,
    status: round.status,
    template: round.template,
    periodStart: day(round.periodStart)!,
    periodEnd: day(round.periodEnd)!,
    selfDueDate: day(round.selfDueDate)!,
    supervisorDueDate: day(round.supervisorDueDate)!,
    completeByDate: day(round.completeByDate),
    audience: round.audience,
    createdAt: round.createdAt.toISOString(),
    appraisals: items,
    withoutSupervisor: items.filter((i) => !i.supervisorName && i.stage !== "CANCELLED").length,
  };
}

export async function getRoundFormData(organizationId: string) {
  const [templates, departments, employees] = await Promise.all([
    prisma.appraisalTemplate.findMany({ where: { organizationId, status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.department.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.employee.findMany({
      where: { organizationId, isArchived: false, employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] }, ...staffOnlyEmployeeWhere() },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true, department: { select: { name: true } } },
    }),
  ]);
  return {
    templates,
    departments,
    employees: employees.map((e) => ({ id: e.id, name: personName(e), number: e.employeeNumber, department: e.department?.name ?? null })),
  };
}

export type AppraisalReport = {
  rounds: { id: string; title: string }[];
  roundId: string | null;
  rows: DepartmentScoreRow[];
  total: number;
  average: number | null;
};

/** HR report: approved scores by department (one round or all). */
export async function getAppraisalReport(organizationId: string, roundId: string | null): Promise<AppraisalReport> {
  const [rounds, rows] = await Promise.all([
    prisma.appraisalRound.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
    prisma.performanceAppraisal.findMany({
      where: { stage: "APPROVED", ...(roundId ? { roundId } : { roundId: { not: null } }), employee: { organizationId, ...staffOnlyEmployeeWhere() } },
      select: { overallScore: true, employee: { select: { department: { select: { name: true } } } } },
    }),
  ]);
  const scored = rows.map((r) => ({ department: r.employee.department?.name ?? null, score: num(r.overallScore) }));
  const all = scored.map((r) => r.score).filter((s): s is number => s != null);
  return {
    rounds,
    roundId,
    rows: scoresByDepartment(scored),
    total: all.length,
    average: all.length ? Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 100) / 100 : null,
  };
}

/** Approved appraisals on an employee's file (for HR, and for the employee). */
export async function getApprovedAppraisalsForEmployee(employeeId: string) {
  const rows = await prisma.performanceAppraisal.findMany({
    where: { employeeId, stage: "APPROVED", employee: staffOnlyEmployeeWhere() },
    orderBy: { periodEnd: "desc" },
    select: { id: true, title: true, periodStart: true, periodEnd: true, overallScore: true, overallBand: true, lockedAt: true },
  });
  return rows.map((r) => {
    const score = num(r.overallScore);
    return {
      id: r.id,
      title: r.title,
      periodStart: day(r.periodStart)!,
      periodEnd: day(r.periodEnd)!,
      lockedAt: iso(r.lockedAt),
      overall: score != null ? { score, band: isBand(r.overallBand) ? r.overallBand : bandFor(score) } : null,
    };
  });
}
