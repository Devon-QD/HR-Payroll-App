/**
 * Appraisal templates (HR): sections of questions rated 1–5. Pure and
 * client-safe; the editor sends the whole template as JSON.
 */

import { DEFAULT_RATING_LABELS, parseRatingLabels, type RatingLabel } from "@/src/modules/appraisals/lib/appraisal-scoring";

export const MAX_SECTIONS = 12;
export const MAX_QUESTIONS_PER_SECTION = 30;
export const MAX_WEIGHT = 100;

export type TemplateQuestionInput = {
  id?: string | null;
  prompt: string;
  guidance: string;
  weight: number;
  allowComment: boolean;
};

export type TemplateSectionInput = {
  id?: string | null;
  title: string;
  description: string;
  weight: number;
  questions: TemplateQuestionInput[];
};

export type TemplateInput = {
  name: string;
  description: string;
  requireCommentAtExtremes: boolean;
  /** Days to appeal a finished appraisal. Null = no appeals. */
  appealDays?: number | null;
  ratingLabels: RatingLabel[];
  sections: TemplateSectionInput[];
};

export function emptyQuestion(): TemplateQuestionInput {
  return { prompt: "", guidance: "", weight: 1, allowComment: true };
}

export function emptySection(): TemplateSectionInput {
  return { title: "", description: "", weight: 1, questions: [emptyQuestion()] };
}

/** A sensible starting point for a new template. */
export function starterTemplate(): TemplateInput {
  const q = (prompt: string, guidance = ""): TemplateQuestionInput => ({ prompt, guidance, weight: 1, allowComment: true });
  return {
    name: "",
    description: "",
    requireCommentAtExtremes: true,
    ratingLabels: DEFAULT_RATING_LABELS.map((l) => ({ ...l })),
    sections: [
      {
        title: "Job knowledge and quality of work",
        description: "",
        weight: 2,
        questions: [
          q("Knows the duties of the job and the procedures that apply."),
          q("Work is accurate, thorough and neat."),
          q("Gets the required amount of work done on time."),
        ],
      },
      {
        title: "Conduct and teamwork",
        description: "",
        weight: 1,
        questions: [
          q("Attendance and punctuality."),
          q("Works well with colleagues and the public."),
          q("Takes initiative and responsibility."),
        ],
      },
    ],
  };
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function weight(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : Number.NaN;
}

/** Parse the editor's JSON (null when it is not a template at all). */
export function parseTemplateInput(raw: unknown): TemplateInput | null {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.sections)) return null;
  return {
    name: text(v.name, 120),
    description: text(v.description, 2000),
    requireCommentAtExtremes: v.requireCommentAtExtremes !== false,
    appealDays: v.appealDays === null || v.appealDays === undefined || v.appealDays === "" ? null : Number(v.appealDays),
    ratingLabels: parseRatingLabels(v.ratingLabels).map((l, i) => {
      const given = Array.isArray(v.ratingLabels) ? (v.ratingLabels[i] as Partial<RatingLabel> | undefined) : undefined;
      return { ...l, label: text(given?.label ?? l.label, 40) || l.label, description: text(given?.description ?? l.description, 300) };
    }),
    sections: v.sections.slice(0, MAX_SECTIONS + 1).map((section) => {
      const s = (section ?? {}) as Record<string, unknown>;
      const questions = Array.isArray(s.questions) ? s.questions : [];
      return {
        id: typeof s.id === "string" ? s.id : null,
        title: text(s.title, 160),
        description: text(s.description, 1000),
        weight: weight(s.weight),
        questions: questions.slice(0, MAX_QUESTIONS_PER_SECTION + 1).map((question) => {
          const q = (question ?? {}) as Record<string, unknown>;
          return {
            id: typeof q.id === "string" ? q.id : null,
            prompt: text(q.prompt, 500),
            guidance: text(q.guidance, 1000),
            weight: weight(q.weight),
            allowComment: q.allowComment !== false,
          };
        }),
      };
    }),
  };
}

export type TemplateErrors = { errors: string[]; fieldErrors: Record<string, string> };

/** Problems that stop the template being saved. Field keys: name, s{i}.title, s{i}.q{j}.prompt, … */
export function validateTemplate(input: TemplateInput): TemplateErrors {
  const errors: string[] = [];
  const fieldErrors: Record<string, string> = {};
  if (input.name.length < 3) fieldErrors.name = "Give the template a name (at least 3 characters).";
  if (input.appealDays != null && !(Number.isInteger(input.appealDays) && input.appealDays >= 1 && input.appealDays <= 365)) fieldErrors.appealDays = "Give 1 to 365 days, or leave it empty for no appeals.";
  if (input.sections.length === 0) errors.push("Add at least one section.");
  if (input.sections.length > MAX_SECTIONS) errors.push(`Use at most ${MAX_SECTIONS} sections.`);
  input.ratingLabels.forEach((l) => {
    if (!l.label.trim()) fieldErrors[`label${l.value}`] = `Name rating ${l.value}.`;
  });
  let positiveSections = 0;
  input.sections.forEach((section, i) => {
    const at = `Section ${i + 1}`;
    if (!section.title) fieldErrors[`s${i}.title`] = `${at}: add a title.`;
    if (!Number.isFinite(section.weight) || section.weight < 0 || section.weight > MAX_WEIGHT) {
      fieldErrors[`s${i}.weight`] = `${at}: the weight must be from 0 to ${MAX_WEIGHT}.`;
    } else if (section.weight > 0) {
      positiveSections += 1;
    }
    if (section.questions.length === 0) errors.push(`${at}: add at least one question.`);
    if (section.questions.length > MAX_QUESTIONS_PER_SECTION) errors.push(`${at}: use at most ${MAX_QUESTIONS_PER_SECTION} questions.`);
    let positiveQuestions = 0;
    section.questions.forEach((question, j) => {
      if (question.prompt.length < 3) fieldErrors[`s${i}.q${j}.prompt`] = `${at}, question ${j + 1}: write the question.`;
      if (!Number.isFinite(question.weight) || question.weight < 0 || question.weight > MAX_WEIGHT) {
        fieldErrors[`s${i}.q${j}.weight`] = `${at}, question ${j + 1}: the weight must be from 0 to ${MAX_WEIGHT}.`;
      } else if (question.weight > 0) {
        positiveQuestions += 1;
      }
    });
    if (section.questions.length > 0 && positiveQuestions === 0 && section.weight > 0) {
      errors.push(`${at}: at least one question needs a weight above 0.`);
    }
  });
  if (input.sections.length > 0 && positiveSections === 0) errors.push("At least one section needs a weight above 0.");
  return { errors, fieldErrors };
}

export function templateQuestionCount(input: { sections: { questions: unknown[] }[] }): number {
  return input.sections.reduce((sum, s) => sum + s.questions.length, 0);
}

/** Each section's share of the overall score, as whole percentages for the editor. */
export function sectionPercents(sections: { weight: number }[]): number[] {
  const total = sections.reduce((sum, s) => sum + (Number.isFinite(s.weight) && s.weight > 0 ? s.weight : 0), 0);
  return sections.map((s) => (total > 0 && Number.isFinite(s.weight) && s.weight > 0 ? Math.round((s.weight / total) * 100) : 0));
}
