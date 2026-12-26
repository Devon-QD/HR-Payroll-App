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
  const roles = viewerRoles(capabilities, row);
  if (roles.length === 0) return null;
  return { row, facts, roles, organizationId };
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

export type AppraisalDetail = {
  id: string;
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
  overallScore: true,
  overallBand: true,
  supervisorComments: true,
  developmentPlan: true,
  nextPeriodGoals: true,
  employeeAcceptedAt: true,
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

export async function getAppraisalDetail(appraisalId: string, capabilities: UserCapabilities): Promise<AppraisalDetail | null> {
  const access = await loadAppraisalAccess(appraisalId, capabilities);
  if (!access) return null;
  const row = await prisma.performanceAppraisal.findUnique({ where: { id: appraisalId }, select: detailSelect });
  if (!row) return null;
  const { facts, roles } = access;
  const visibility = ratingVisibility(roles, facts);
  const actions = actionsFor(roles, facts);
  const names = await userNames([row.hrReviewedByUserId, row.gmApprovedByUserId]);
  const showOverall = visibility.finalRatings && row.overallScore != null;
  const score = num(row.overallScore);
  const supEmployee = row.supervisor?.employee ?? null;

  return {
    id: row.id,
    title: row.title,
    stage: facts.stage,
    waitingOn: waitingOn(facts),
    roles,
    actions,
    visibility,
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
    returned: row.returnedAt ? { at: row.returnedAt.toISOString(), reason: row.returnedReason } : null,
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
  dueDate: string | null;
  overall: { score: number; band: Band } | null;
  roles: ViewerRole[];
};

const listSelect = {
  ...appraisalAccessSelect,
  title: true,
  selfDueDate: true,
  supervisorDueDate: true,
  overallScore: true,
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
  if (actions.includes("SUPERVISOR_RATE") || actions.includes("FINALISE")) return day(row.supervisorDueDate);
  if (facts.stage === "RATING") return day(row.supervisorDueDate);
  return day(row.round?.completeByDate);
}

function toListItem(row: ListRow, capabilities: UserCapabilities): AppraisalListItem | null {
  const facts = flowFacts(row);
  if (!facts) return null;
  const roles = viewerRoles(capabilities, row);
  if (roles.length === 0) return null;
  const actions = actionsFor(roles, facts);
  const visibility = ratingVisibility(roles, facts);
  const score = num(row.overallScore);
  return {
    id: row.id,
    title: row.title,
    employeeName: personName(row.employee),
    employeeNumber: row.employee.employeeNumber,
    department: row.employee.department?.name ?? null,
    supervisorName: row.supervisor ? `${row.supervisor.firstName} ${row.supervisor.lastName}`.trim() : null,
    stage: facts.stage,
    waitingOn: waitingOn(facts),
    myActions: actions,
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
  const items = rows.map((r) => toListItem(r, capabilities)).filter((v): v is AppraisalListItem => v !== null);
  return {
    capabilities,
    isHr,
    mine: items.filter((i) => i.roles.includes("employee")),
    toAct: items.filter((i) => !i.roles.includes("employee") && i.myActions.some((a) => a !== "CHANGE_SUPERVISOR" && a !== "CANCEL")),
    asSupervisor: items.filter((i) => i.roles.includes("supervisor")),
    approvals: items.filter((i) => (i.roles.includes("gm") || i.roles.includes("hr_reviewer")) && (i.stage === "HR_REVIEW" || i.stage === "GM_APPROVAL" || i.stage === "APPROVED")),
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
  const items = rows.map((r) => toListItem(r, capabilities)).filter((v): v is AppraisalListItem => v !== null);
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
