import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { resolveAppraisalSupervisor } from "@/src/modules/appraisals/services/appraisal-routing";
import { supervisorCandidates } from "@/src/modules/appraisals/data/get-appraisals";
import { userNames } from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import { probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { addDays, parseObjectiveResults, parseObjectives, suggestedReviews, type Advice, type ObjectiveResult, type PlanReviewInput, type ReviewResult } from "@/src/modules/hr/lib/probation-plan";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

const iso = (date: Date) => date.toISOString().slice(0, 10);
const nameOf = (p: { firstName: string; lastName: string; preferredName: string | null }) => `${p.preferredName?.trim() || p.firstName} ${p.lastName}`.trim();
const person = { select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true } } as const;

export type ReviewView = {
  id: string; label: string; dueOn: string; needsAppraisal: boolean; overdue: boolean;
  done: { at: string; by: string | null; result: ReviewResult; objectives: { text: string; result: ObjectiveResult }[]; comments: string | null; advice: Advice | null; reference: string | null; appraisal: { id: string; title: string } | null } | null;
};
export type PlanView = { id: string; seen: string; startsOn: string; reviewerUserId: string; reviewer: string; secondPerson: boolean; notes: string; objectives: string[]; reviews: ReviewView[]; made: { by: string | null; at: string } };

async function toViews(rows: Prisma.ProbationReviewGetPayload<object>[]): Promise<ReviewView[]> {
  const [names, appraisals] = await Promise.all([
    userNames(rows.map((r) => r.completedByUserId)),
    prisma.performanceAppraisal.findMany({ where: { id: { in: rows.flatMap((r) => r.appraisalId ?? []) } }, select: { id: true, title: true } }),
  ]);
  const today = todayIsoDate();
  return rows.map((r) => ({
    id: r.id, label: r.label, dueOn: iso(r.dueOn), needsAppraisal: r.needsAppraisal, overdue: !r.completedAt && iso(r.dueOn) < today,
    done: r.completedAt ? {
      at: r.completedAt.toISOString(), by: names.get(r.completedByUserId ?? "") ?? null, result: r.result as ReviewResult, objectives: parseObjectiveResults(r.objectiveResults), comments: r.comments, advice: r.recommendation as Advice | null, reference: r.reference, appraisal: appraisals.find((a) => a.id === r.appraisalId) ?? null,
    } : null,
  }));
}

export async function getProbationPlan(organizationId: string, employeeId: string, contractId: string): Promise<PlanView | null> {
  const plan = await prisma.probationPlan.findFirst({ where: { contractId, employeeId, organizationId }, include: { reviews: { orderBy: [{ dueOn: "asc" }, { createdAt: "asc" }] } } });
  if (!plan) return null;
  const names = await userNames([plan.reviewerUserId, plan.createdByUserId]);
  return {
    id: plan.id, seen: plan.updatedAt.toISOString(), startsOn: iso(plan.startsOn), reviewerUserId: plan.reviewerUserId, reviewer: names.get(plan.reviewerUserId) ?? "Someone who has left", secondPerson: plan.secondPerson, notes: plan.notes ?? "", objectives: parseObjectives(plan.objectives),
    reviews: await toViews(plan.reviews), made: { by: names.get(plan.createdByUserId) ?? null, at: plan.createdAt.toISOString() },
  };
}

export type PlanPage = {
  contractId: string; employeeId: string; name: string; startDate: string; endsOn: string; jobTitle: string; plan: PlanView | null; /** False once decided or closed. */ live: boolean;
  people: { userId: string; name: string; position: string | null }[]; suggested: { reviewerUserId: string; reviews: PlanReviewInput[] }; positionId: string | null;
};

export async function getPlanPage(organizationId: string, employeeId: string, contractId: string): Promise<PlanPage | null> {
  const [contract, plan, people, supervisor, open] = await Promise.all([
    prisma.employmentContract.findFirst({ where: { id: contractId, employeeId, employee: { organizationId, AND: staffOnlyEmployeeWhere() }, probationEndDate: { not: null } }, select: { startDate: true, probationEndDate: true, jobTitle: true, employee: { select: { ...person.select, positionId: true } } } }),
    getProbationPlan(organizationId, employeeId, contractId),
    supervisorCandidates(organizationId, employeeId),
    resolveAppraisalSupervisor(organizationId, employeeId).catch(() => null),
    prisma.employmentContract.count({ where: { id: contractId, isCurrent: true, status: "ACTIVE", ...probationUndecidedWhere } }),
  ]);
  if (!contract) return null;
  const [startDate, endsOn] = [iso(contract.startDate), iso(contract.probationEndDate!)];
  return {
    contractId, employeeId, name: nameOf(contract.employee), startDate, endsOn, jobTitle: contract.jobTitle, plan, live: open > 0, people, positionId: contract.employee.positionId,
    suggested: { reviewerUserId: people.some((p) => p.userId === supervisor?.userId) ? supervisor!.userId : "", reviews: suggestedReviews(startDate, endsOn, todayIsoDate()) },
  };
}

/** Reviews a person is asked to do: due within two weeks, or late. */
export async function listMyProbationReviews(organizationId: string, userId: string) {
  const rows = await prisma.probationReview.findMany({
    where: { completedAt: null, dueOn: { lte: new Date(`${addDays(todayIsoDate(), 14)}T00:00:00.000Z`) }, plan: { organizationId, reviewerUserId: userId, contract: { isCurrent: true, status: "ACTIVE", ...probationUndecidedWhere, employee: staffOnlyEmployeeWhere() } } },
    orderBy: { dueOn: "asc" }, include: { plan: { select: { contract: { select: { employee: person } } } } },
  });
  return rows.map((r) => ({ id: r.id, label: r.label, dueOn: iso(r.dueOn), name: nameOf(r.plan.contract.employee), at: r.createdAt }));
}

export type ReviewPage = { name: string; jobTitle: string; endsOn: string; live: boolean; review: ReviewView; objectives: string[]; notes: string; earlier: ReviewView[]; appraisals: { id: string; title: string }[] };

/** One review, for the person named to do it or for HR. Nobody sees their own. */
export async function getReviewPage(organizationId: string, reviewId: string, viewer: { userId: string; employeeId: string | null; isHr: boolean }): Promise<ReviewPage | null> {
  const row = await prisma.probationReview.findFirst({ where: { id: reviewId, plan: { organizationId, contract: { employee: staffOnlyEmployeeWhere() } } }, include: { plan: { include: { reviews: { orderBy: { dueOn: "asc" } }, contract: { select: { id: true, jobTitle: true, probationEndDate: true, employee: person } } } } } });
  if (!row) return null;
  const { plan } = row, { employee } = plan.contract;
  if (employee.id === viewer.employeeId || (plan.reviewerUserId !== viewer.userId && !viewer.isHr)) return null;
  const [views, live, appraisals] = await Promise.all([
    toViews(plan.reviews),
    prisma.employmentContract.count({ where: { id: plan.contractId, isCurrent: true, status: "ACTIVE", ...probationUndecidedWhere } }),
    prisma.performanceAppraisal.findMany({ where: { employeeId: employee.id, cancelledAt: null, status: { not: "CANCELLED" }, ...(viewer.isHr ? {} : { supervisorUserId: viewer.userId }) }, orderBy: { periodEnd: "desc" }, take: 20, select: { id: true, title: true } }),
  ]);
  return { name: nameOf(employee), jobTitle: plan.contract.jobTitle, endsOn: plan.contract.probationEndDate ? iso(plan.contract.probationEndDate) : "", live: live > 0, review: views.find((v) => v.id === row.id)!, objectives: parseObjectives(plan.objectives), notes: plan.notes ?? "", earlier: views.filter((v) => v.id !== row.id && v.done), appraisals };
}
