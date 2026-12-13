/** Probation plans: words and rules shared by the forms and the service (client-safe). Days are ISO. */

export const REVIEW_RESULTS = { ON_TRACK: "On track", NEEDS_WORK: "Needs work", NOT_MEETING: "Not meeting what is expected" } as const;
export type ReviewResult = keyof typeof REVIEW_RESULTS;
export const OBJECTIVE_RESULTS = { MET: "Met", PARTLY: "Partly", NOT_YET: "Not yet" } as const;
export type ObjectiveResult = keyof typeof OBJECTIVE_RESULTS;
export const ADVICE = { CONFIRM: "Confirm the appointment", EXTEND: "Extend the probation", END: "Do not continue" } as const;
export type Advice = keyof typeof ADVICE;
export const isResult = (v: unknown): v is ReviewResult => typeof v === "string" && Object.hasOwn(REVIEW_RESULTS, v);
export const isObjectiveResult = (v: unknown): v is ObjectiveResult => typeof v === "string" && Object.hasOwn(OBJECTIVE_RESULTS, v);
export const isAdvice = (v: unknown): v is Advice => typeof v === "string" && Object.hasOwn(ADVICE, v);

export type PlanReviewInput = { id: string | null; label: string; dueOn: string; needsAppraisal: boolean };
export type PlanInput = { startsOn: string; reviewerUserId: string; secondPerson: boolean; notes: string; objectives: string[]; reviews: PlanReviewInput[] };

const day = (iso: string) => Date.parse(`${iso}T00:00:00.000Z`);
export const addDays = (iso: string, days: number) => new Date(day(iso) + days * 86_400_000).toISOString().slice(0, 10);
export const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(day(value)) && addDays(value, 0) === value;

/** A halfway review and one two weeks before the end, leaving out days already gone. HR can change them. */
export function suggestedReviews(startsOn: string, endsOn: string, today: string): PlanReviewInput[] {
  const length = Math.round((day(endsOn) - day(startsOn)) / 86_400_000);
  const review = (label: string, dueOn: string) => ({ id: null, label, dueOn, needsAppraisal: false });
  const half = addDays(startsOn, Math.floor(length / 2));
  const last = addDays(endsOn, -14) > startsOn ? addDays(endsOn, -14) : endsOn;
  return [...(length >= 60 && half > today ? [review("Halfway review", half)] : []), review("Final review", last >= today ? last : endsOn)];
}

export function planProblem(input: PlanInput, contract: { startDate: string; probationEndDate: string }): string | null {
  if (!isDay(input.startsOn) || input.startsOn < contract.startDate || input.startsOn > contract.probationEndDate) return "The probation must start on or after the contract does, and before it ends.";
  if (!input.reviewerUserId) return "Choose who does the reviews.";
  if (!input.reviews.length) return "Add at least one review.";
  if (input.reviews.length > 12) return "Use 12 reviews or fewer.";
  if (input.objectives.length > 20) return "Use 20 objectives or fewer.";
  for (const r of input.reviews) {
    if (!r.label) return "Give every review a name.";
    if (!isDay(r.dueOn)) return `Enter the day for ${r.label}.`;
    if (r.dueOn < input.startsOn || r.dueOn > contract.probationEndDate) return `${r.label} must be during the probation.`;
  }
  return null;
}

export type ReviewInput = { result: string; objectives: { text: string; result: string }[]; comments: string; recommendation: string; reference: string; appraisalId: string };

export function reviewProblem(input: ReviewInput, plan: { objectives: string[]; needsAppraisal: boolean }): string | null {
  if (!isResult(input.result)) return "Say how they are doing.";
  if (plan.objectives.some((text) => !isObjectiveResult(input.objectives.find((o) => o.text === text)?.result))) return "Answer every objective.";
  if (input.recommendation && !isAdvice(input.recommendation)) return "Choose the advice from the list.";
  if (input.result !== "ON_TRACK" && input.comments.length < 5) return "Say what has to improve.";
  if (plan.needsAppraisal && !input.appraisalId) return "Choose the appraisal this review needs.";
  return null;
}

/** Why confirming needs words, or null. The plan never blocks HR; it asks for the reason. */
export const confirmNeedsReason = (openReviews: number, reason: string) =>
  openReviews > 0 && reason.trim().length < 5 ? `${openReviews === 1 ? "A review is" : `${openReviews} reviews are`} not done yet. Give the reason for confirming without ${openReviews === 1 ? "it" : "them"}.` : null;

export const parseObjectives = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
export const parseObjectiveResults = (value: unknown): { text: string; result: ObjectiveResult }[] =>
  Array.isArray(value) ? value.flatMap((v) => { const o = v as { text?: unknown; result?: unknown } | null; return o && typeof o.text === "string" && isObjectiveResult(o.result) ? [{ text: o.text, result: o.result }] : []; }) : [];
