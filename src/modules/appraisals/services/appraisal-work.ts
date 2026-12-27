/** Reading, checking and storing what people write on a governed appraisal. */
import { enqueue } from "@/src/modules/governance/services/outbox";
import { Prisma, type PerformanceAppraisal } from "@/generated/prisma/client";
import { TEXT_MAX } from "@/src/modules/appraisals/lib/appraisal-flow";
import { isFinalRating, isWholeRating, overallScore, ratingGap, suggestedFinalRating, validateFinalRatings, validateRatings, type OverallScore } from "@/src/modules/appraisals/lib/appraisal-scoring";

type Tx = Prisma.TransactionClient;
export type Entry = { questionId: string; rating: number | null; comment: string | null; allowComment: boolean };
type Refusal = { refusal: string; fields?: Record<string, string> };

export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const words = (v: unknown, max = TEXT_MAX): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const number = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : Number.NaN);
const dec = (v: number | null) => (v == null ? null : new Prisma.Decimal(v));
export const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

export async function loadForWork(tx: Tx, id: string) {
  return tx.performanceAppraisal.findUnique({
    where: { id },
    include: {
      criteria: { orderBy: [{ sectionSortOrder: "asc" }, { sortOrder: "asc" }] },
      template: { select: { requireCommentAtExtremes: true, appealDays: true } },
      reviews: true, followUps: true,
      employee: { select: { firstName: true, lastName: true, organizationId: true, user: { select: { id: true } } } },
    },
  });
}
/** HR hears that there is a dispute, not what was said. The notice opens the appraisal. */
export async function tellHrOfDispute(tx: Tx, a: { id: string; organizationId: string; employeeName: string; employeeUserId: string | null }, what: "DISAGREED" | "APPEALED", key: string): Promise<void> {
  const did = what === "APPEALED" ? "appealed a finished appraisal" : "disagreed with the ratings in an appraisal";
  await enqueue(tx, a.organizationId, [{
    eventKey: `appraisal:${a.id}:${what.toLowerCase()}:${key}`, topic: "DISAGREEMENT", title: `Appraisal ${what === "APPEALED" ? "appeal" : "disagreement"}: ${a.employeeName}`, message: `${a.employeeName} ${did}. It follows its workflow; you don't need to do anything unless a stage is yours.`,
    moduleKey: "hr", actionUrl: `/appraisals/${a.id}`, relatedType: "PerformanceAppraisal", relatedId: a.id, userIds: [], capabilityCode: "people.manage", excludeUserIds: a.employeeUserId ? [a.employeeUserId] : [], preference: "appraisals",
  }]);
}
export type WorkRow = NonNullable<Awaited<ReturnType<typeof loadForWork>>>;
type Criterion = WorkRow["criteria"][number];

export function readRatings(a: WorkRow, value: unknown): Entry[] {
  const sent = obj(value);
  return a.criteria.map((c) => { const p = obj(sent[c.id]); return { questionId: c.id, rating: number(p.rating), comment: words(p.comment) || null, allowComment: c.allowComment }; });
}
export function ratingsProblem(a: WorkRow, entries: Entry[], submit: boolean): Refusal | null {
  const bad = entries.find((e) => e.rating != null && !isWholeRating(e.rating));
  if (bad) return { refusal: "Ratings are whole numbers from 1 to 5.", fields: { [bad.questionId]: "Ratings are whole numbers from 1 to 5." } };
  if (!submit) return null;
  const fields = validateRatings(entries, { requireCommentAtExtremes: a.template?.requireCommentAtExtremes ?? true });
  const n = Object.keys(fields).length;
  return n ? { refusal: `Answer every question before you submit (${n} to fix).`, fields } : null;
}
export async function writeRatings(tx: Tx, side: "employee" | "supervisor", entries: Entry[]) {
  for (const e of entries) await tx.performanceAppraisalCriterion.update({ where: { id: e.questionId }, data: side === "employee" ? { employeeRating: dec(e.rating), employeeComments: e.comment } : { supervisorRating: dec(e.rating), supervisorComments: e.comment } });
}
export const reviewRatings = (entries: Entry[]) => json(Object.fromEntries(entries.map((e) => [e.questionId, { rating: e.rating, comment: e.comment }])));

export type Final = { questionId: string; rating: number | null };
export const readFinals = (criteria: readonly { id: string }[], value: unknown): Final[] => { const sent = obj(value); return criteria.map((c) => ({ questionId: c.id, rating: number(sent[c.id]) })); };
export function finalsProblem(finals: Final[], submit: boolean): Refusal | null {
  const bad = finals.find((f) => f.rating != null && !isFinalRating(f.rating));
  if (bad) return { refusal: "Final ratings are from 1.0 to 5.0, one decimal.", fields: { [bad.questionId]: "From 1.0 to 5.0, one decimal." } };
  if (!submit) return null;
  const fields = validateFinalRatings(finals);
  return Object.keys(fields).length ? { refusal: "Set a final rating for every question.", fields } : null;
}
export async function writeFinals(tx: Tx, finals: Final[]) {
  for (const f of finals) await tx.performanceAppraisalCriterion.update({ where: { id: f.questionId }, data: { finalRating: dec(f.rating) } });
}
export function scoreOf(criteria: readonly Pick<Criterion, "id" | "sectionTitle" | "sectionWeight" | "weight">[], finals: Final[]): OverallScore {
  const by = new Map(finals.map((f) => [f.questionId, f.rating]));
  return overallScore(criteria.map((c) => ({ id: c.id, section: c.sectionTitle ?? "", sectionWeight: Number(c.sectionWeight ?? 1), weight: Number(c.weight), finalRating: by.get(c.id) ?? null })));
}
export const finalsOf = (criteria: readonly Pick<Criterion, "id" | "finalRating">[]): Final[] => criteria.map((c) => ({ questionId: c.id, rating: c.finalRating == null ? null : Number(c.finalRating) }));
export const sameFinals = (a: Final[], b: Final[]) => a.every((x) => x.rating === b.find((y) => y.questionId === x.questionId)?.rating);

/**
 * Both ratings are in: start the final ratings from them, 70/30 as always, or
 * from the supervisor's alone when the employee gave none.
 */
export async function startFinals(tx: Tx, id: string): Promise<{ overallRating: number | null; ratingGap: number | null }> {
  const a = (await loadForWork(tx, id))!;
  const finals: Final[] = [];
  let gap: number | null = null;
  for (const c of a.criteria) {
    const own = c.employeeRating == null || !a.employeeSubmittedAt ? null : Number(c.employeeRating);
    const theirs = c.supervisorRating == null ? null : Number(c.supervisorRating);
    const start = theirs == null ? null : own == null ? theirs : suggestedFinalRating(theirs, own);
    const apart = ratingGap(theirs, own);
    if (apart != null) gap = Math.max(gap ?? 0, apart);
    finals.push({ questionId: c.id, rating: start });
    await tx.performanceAppraisalCriterion.update({ where: { id: c.id }, data: { suggestedRating: dec(start), finalRating: dec(start) } });
  }
  const overall = scoreOf(a.criteria, finals);
  await tx.performanceAppraisal.update({ where: { id }, data: { overallScore: dec(overall?.score ?? null), overallBand: overall?.band ?? null } });
  return { overallRating: overall?.score ?? null, ratingGap: gap };
}

export const isShared = (a: Pick<PerformanceAppraisal, "employeeAcceptedAt" | "queryRaisedAt" | "employeeAcknowledgedAt" | "stage">) => Boolean(a.employeeAcceptedAt || a.queryRaisedAt || a.employeeAcknowledgedAt || a.stage === "APPROVED" || a.stage === "EMPLOYEE_REVIEW");

export type RevisionSnapshot = {
  /** The employee had seen these results. */
  shared: boolean;
  criteria: { id: string; section: string | null; title: string; employeeRating: number | null; employeeComments: string | null; supervisorRating: number | null; supervisorComments: string | null; finalRating: number | null }[];
  supervisorComments: string | null; developmentPlan: string | null; nextPeriodGoals: string | null; employeeComments: string | null;
  response: { accepted: boolean; reason: string | null; at: string | null; answer: string | null; outcome: string | null } | null;
  signatures: { employee: string | null; employeeAt: string | null; supervisor: string | null; supervisorAt: string | null };
  reviews: { stage: string; reviewerUserId: string; ratings: unknown; comment: string | null }[];
  followUps: { title: string; dueOn: string }[];
};

/** Keep everything as it stands before it changes. Never edited afterwards. */
export async function keepRevision(tx: Tx, id: string, input: { reason: "CHANGED" | "SENT_BACK" | "APPEAL"; note: string | null; actorUserId: string | null; now: Date }) {
  const a = await loadForWork(tx, id);
  if (!a) return;
  const n = (v: Prisma.Decimal | null) => (v == null ? null : Number(v));
  const snapshot: RevisionSnapshot = {
    shared: isShared(a),
    criteria: a.criteria.map((c) => ({ id: c.id, section: c.sectionTitle, title: c.title, employeeRating: n(c.employeeRating), employeeComments: c.employeeComments, supervisorRating: n(c.supervisorRating), supervisorComments: c.supervisorComments, finalRating: n(c.finalRating) })),
    supervisorComments: a.supervisorComments, developmentPlan: a.developmentPlan, nextPeriodGoals: a.nextPeriodGoals, employeeComments: a.employeeComments,
    response: a.employeeAcceptedAt || a.queryRaisedAt ? { accepted: a.employeeAcceptedAt != null, reason: a.queryReason, at: (a.queryRaisedAt ?? a.employeeAcceptedAt)?.toISOString() ?? null, answer: a.queryResponse, outcome: a.queryOutcome } : null,
    signatures: { employee: a.employeeSignedName, employeeAt: a.employeeAcknowledgedAt?.toISOString() ?? null, supervisor: a.supervisorSignedName, supervisorAt: a.supervisorSignedAt?.toISOString() ?? null },
    reviews: a.reviews.filter((r) => r.submittedAt).map((r) => ({ stage: r.stageName, reviewerUserId: r.reviewerUserId, ratings: r.ratings, comment: r.comment })),
    followUps: a.followUps.map((f) => ({ title: f.title, dueOn: f.dueOn.toISOString().slice(0, 10) })),
  };
  const last = await tx.appraisalRevision.findFirst({ where: { appraisalId: id }, orderBy: { revision: "desc" }, select: { revision: true } });
  await tx.appraisalRevision.create({ data: { appraisalId: id, revision: (last?.revision ?? 0) + 1, reason: input.reason, note: input.note, overallScore: a.overallScore, overallBand: a.overallBand, snapshot: json(snapshot), createdByUserId: input.actorUserId, createdAt: input.now } });
}
