/**
 * Appraisal maths (owner decisions, Dec 2026). Pure and client-safe.
 *
 * - Ratings are 1–5. The employee and the supervisor each rate every question.
 * - The suggested final rating is 70% supervisor + 30% employee (one decimal);
 *   the supervisor may change it.
 * - A gap of 2 or more between the two ratings is flagged for the review talk.
 * - The overall score is the weighted average of the final ratings. Sections
 *   carry a weight among sections, questions a weight within their section.
 * - Bands: 4.5+ Outstanding, 3.5+ Exceeds, 2.5+ Meets, 1.5+ Needs
 *   improvement, below 1.5 Unsatisfactory.
 */

export const RATING_MIN = 1;
export const RATING_MAX = 5;
export const SUPERVISOR_SHARE = 0.7;
export const EMPLOYEE_SHARE = 0.3;
export const GAP_FLAG_THRESHOLD = 2;

export type RatingLabel = { value: number; label: string; description: string };

export const DEFAULT_RATING_LABELS: RatingLabel[] = [
  { value: 1, label: "Unsatisfactory", description: "Falls well short of what the role needs; immediate improvement required." },
  { value: 2, label: "Needs improvement", description: "Meets some expectations; improvement is needed in key areas." },
  { value: 3, label: "Meets expectations", description: "Fully and reliably does what the role needs." },
  { value: 4, label: "Exceeds expectations", description: "Often goes beyond what the role needs." },
  { value: 5, label: "Outstanding", description: "Consistently exceptional; a model for others." },
];

/** Five labels, values 1..5, falling back to the defaults for anything missing. */
export function parseRatingLabels(value: unknown): RatingLabel[] {
  const list = Array.isArray(value) ? value : [];
  return DEFAULT_RATING_LABELS.map((fallback) => {
    const found = list.find((item) => item && typeof item === "object" && (item as RatingLabel).value === fallback.value) as
      | Partial<RatingLabel>
      | undefined;
    const label = typeof found?.label === "string" && found.label.trim() ? found.label.trim() : fallback.label;
    const description = typeof found?.description === "string" ? found.description.trim() : fallback.description;
    return { value: fallback.value, label, description };
  });
}

export type Band = "OUTSTANDING" | "EXCEEDS" | "MEETS" | "NEEDS_IMPROVEMENT" | "UNSATISFACTORY";

export const BAND_LABEL: Record<Band, string> = {
  OUTSTANDING: "Outstanding",
  EXCEEDS: "Exceeds expectations",
  MEETS: "Meets expectations",
  NEEDS_IMPROVEMENT: "Needs improvement",
  UNSATISFACTORY: "Unsatisfactory",
};

export const BAND_TONE: Record<Band, "success" | "info" | "secondary" | "warning" | "destructive"> = {
  OUTSTANDING: "success",
  EXCEEDS: "success",
  MEETS: "info",
  NEEDS_IMPROVEMENT: "warning",
  UNSATISFACTORY: "destructive",
};

export const BAND_ORDER: Band[] = ["OUTSTANDING", "EXCEEDS", "MEETS", "NEEDS_IMPROVEMENT", "UNSATISFACTORY"];

export function roundTo(value: number, places: number): number {
  const factor = 10 ** places;
  // Nudge by epsilon so 3.45 → 3.5 rather than 3.4 from binary floating point.
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Band for an overall score (compared at two decimals, as shown). */
export function bandFor(score: number): Band {
  const s = roundTo(score, 2);
  if (s >= 4.5) return "OUTSTANDING";
  if (s >= 3.5) return "EXCEEDS";
  if (s >= 2.5) return "MEETS";
  if (s >= 1.5) return "NEEDS_IMPROVEMENT";
  return "UNSATISFACTORY";
}

export function isBand(value: unknown): value is Band {
  return typeof value === "string" && (BAND_ORDER as string[]).includes(value);
}

/** A whole-number rating from 1 to 5. */
export function isWholeRating(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= RATING_MIN && value <= RATING_MAX;
}

/** A final rating: 1.0 to 5.0 in steps of 0.1. */
export function isFinalRating(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= RATING_MIN &&
    value <= RATING_MAX &&
    Math.abs(roundTo(value, 1) - value) < 1e-9
  );
}

/** 70% supervisor + 30% employee, one decimal. */
export function suggestedFinalRating(supervisor: number, employee: number): number {
  return roundTo(SUPERVISOR_SHARE * supervisor + EMPLOYEE_SHARE * employee, 1);
}

export function ratingGap(supervisor: number | null, employee: number | null): number | null {
  if (supervisor == null || employee == null) return null;
  return Math.abs(supervisor - employee);
}

/** Gaps of 2 or more are talked through at the review. */
export function isGapFlagged(supervisor: number | null, employee: number | null): boolean {
  const gap = ratingGap(supervisor, employee);
  return gap != null && gap >= GAP_FLAG_THRESHOLD;
}

export type WeightedQuestion = {
  id: string;
  /** Section key (title or id): questions with the same key share a section. */
  section: string;
  sectionWeight: number;
  weight: number;
};

/**
 * Each question's share of the overall score (sums to 1). Section weights are
 * relative among sections, question weights within their section. A section
 * or a set of questions whose weights are all zero shares equally.
 */
export function effectiveWeights(questions: WeightedQuestion[]): Map<string, number> {
  const out = new Map<string, number>();
  if (questions.length === 0) return out;
  const sections = new Map<string, { weight: number; questions: WeightedQuestion[] }>();
  for (const q of questions) {
    const entry = sections.get(q.section);
    if (entry) entry.questions.push(q);
    else sections.set(q.section, { weight: Math.max(0, q.sectionWeight || 0), questions: [q] });
  }
  const sectionTotal = [...sections.values()].reduce((sum, s) => sum + s.weight, 0);
  for (const section of sections.values()) {
    const sectionShare = sectionTotal > 0 ? section.weight / sectionTotal : 1 / sections.size;
    const questionTotal = section.questions.reduce((sum, q) => sum + Math.max(0, q.weight || 0), 0);
    for (const q of section.questions) {
      const share = questionTotal > 0 ? Math.max(0, q.weight || 0) / questionTotal : 1 / section.questions.length;
      out.set(q.id, sectionShare * share);
    }
  }
  return out;
}

export type ScoredQuestion = WeightedQuestion & { finalRating: number | null };

export type OverallScore = { score: number; band: Band } | null;

/**
 * Weighted average of the final ratings, two decimals. Null until every
 * question with a weight has a final rating.
 */
export function overallScore(questions: ScoredQuestion[]): OverallScore {
  if (questions.length === 0) return null;
  const weights = effectiveWeights(questions);
  let total = 0;
  let weightSum = 0;
  for (const q of questions) {
    const w = weights.get(q.id) ?? 0;
    if (w === 0) continue;
    if (q.finalRating == null || !Number.isFinite(q.finalRating)) return null;
    total += w * q.finalRating;
    weightSum += w;
  }
  if (weightSum === 0) return null;
  const score = roundTo(total / weightSum, 2);
  return { score, band: bandFor(score) };
}

export type RatingEntry = { questionId: string; rating: number | null; comment: string | null; allowComment: boolean };

/**
 * Checks one person's ratings before they submit: every question rated with a
 * whole number 1–5, and a comment with every 1 or 5 when the template asks.
 * Returns field errors keyed by question id.
 */
export function validateRatings(entries: RatingEntry[], options: { requireCommentAtExtremes: boolean }): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const entry of entries) {
    if (entry.rating == null) {
      errors[entry.questionId] = "Choose a rating from 1 to 5.";
      continue;
    }
    if (!isWholeRating(entry.rating)) {
      errors[entry.questionId] = "Ratings are whole numbers from 1 to 5.";
      continue;
    }
    if (
      options.requireCommentAtExtremes &&
      (entry.rating === RATING_MIN || entry.rating === RATING_MAX) &&
      !(entry.comment ?? "").trim()
    ) {
      errors[entry.questionId] = `Add a comment to explain a rating of ${entry.rating}.`;
    }
  }
  return errors;
}

/** Checks the supervisor's final ratings (1.0–5.0, one decimal). */
export function validateFinalRatings(entries: { questionId: string; rating: number | null }[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const entry of entries) {
    if (entry.rating == null) errors[entry.questionId] = "Enter a final rating.";
    else if (!isFinalRating(entry.rating)) errors[entry.questionId] = "Final ratings are from 1.0 to 5.0, one decimal.";
  }
  return errors;
}

/** "3.72" for a score; "—" when there is none. */
export function formatScore(score: number | null | undefined, places = 2): string {
  return score == null || !Number.isFinite(score) ? "—" : score.toFixed(places);
}

export type DepartmentScoreRow = {
  department: string;
  count: number;
  average: number | null;
  bands: Record<Band, number>;
};

/** HR report: count, average and band spread per department (sorted by name). */
export function scoresByDepartment(rows: { department: string | null; score: number | null }[]): DepartmentScoreRow[] {
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    if (row.score == null) continue;
    const key = row.department?.trim() || "No department";
    const list = groups.get(key) ?? [];
    list.push(row.score);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([department, scores]) => {
      const bands = Object.fromEntries(BAND_ORDER.map((b) => [b, 0])) as Record<Band, number>;
      for (const s of scores) bands[bandFor(s)] += 1;
      const average = scores.length ? roundTo(scores.reduce((a, b) => a + b, 0) / scores.length, 2) : null;
      return { department, count: scores.length, average, bands };
    })
    .sort((a, b) => a.department.localeCompare(b.department));
}
