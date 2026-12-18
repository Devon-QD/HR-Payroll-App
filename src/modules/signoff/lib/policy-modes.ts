/**
 * What people are asked to do with a policy, and where each person stands.
 * Pure (no Prisma). Client-safe.
 */
export const POLICY_MODES = ["SIGN", "ACKNOWLEDGE", "CONFIRM", "READ", "QUIZ", "VERIFY", "INFO"] as const;
export type PolicyMode = (typeof POLICY_MODES)[number];

export const MODE_LABEL: Record<PolicyMode, string> = {
  SIGN: "Read and sign",
  ACKNOWLEDGE: "Read, understand and acknowledge",
  CONFIRM: "Read and confirm",
  READ: "Read",
  QUIZ: "Answer questions about it",
  VERIFY: "Acknowledge, then someone checks",
  INFO: "Information only",
};

export const MODE_HELP: Record<PolicyMode, string> = {
  SIGN: "They tick that they agree and type their name.",
  ACKNOWLEDGE: "They confirm they have read and understood it and will follow it.",
  CONFIRM: "They tick that they have read it.",
  READ: "One button to say they have read it.",
  QUIZ: "They acknowledge it and must get enough questions right.",
  VERIFY: "They acknowledge it, then their manager or HR confirms it.",
  INFO: "They are told about it. Nothing is asked of them.",
};

const DONE: Record<PolicyMode, string> = {
  SIGN: "Signed", ACKNOWLEDGE: "Acknowledged", CONFIRM: "Confirmed", READ: "Read", QUIZ: "Acknowledged", VERIFY: "Acknowledged", INFO: "Information only",
};
const ASK: Record<PolicyMode, string> = {
  SIGN: "Read and sign", ACKNOWLEDGE: "Read and acknowledge", CONFIRM: "Read and confirm", READ: "Read", QUIZ: "Read and answer", VERIFY: "Read and acknowledge", INFO: "Open",
};

/** The button that finishes the policy for the reader. */
export const ACTION_BUTTON: Record<PolicyMode, string> = {
  SIGN: "Sign", ACKNOWLEDGE: "Acknowledge", CONFIRM: "Confirm", READ: "I have read it", QUIZ: "Send my answers", VERIFY: "Acknowledge", INFO: "",
};

export type StepDetails = { questions?: number; passMark?: number | null; verifyBy?: string | null };

const checker = (verifyBy: string | null | undefined) => (verifyBy === "HR" ? "HR" : "Your manager");

/**
 * What the reader does, in order, in their words. The same list is shown to
 * the person reading the policy and, as a preview, to whoever sends it out.
 */
export function stepsFor(mode: PolicyMode, details: StepDetails = {}): string[] {
  const read = "Read the policy.";
  switch (mode) {
    case "SIGN": return [read, "Tick that you agree to follow it.", "Type your full name and press Sign."];
    case "ACKNOWLEDGE": return [read, "Tick that you understand it and will follow it.", "Press Acknowledge."];
    case "CONFIRM": return [read, "Tick that you have read it.", "Press Confirm."];
    case "READ": return [read, "Press “I have read it”."];
    case "QUIZ": {
      const total = Math.max(details.questions ?? 0, 1);
      const needed = Math.min(details.passMark ?? total, total);
      const questions = total === 1 ? "the question" : `the ${total} questions`;
      return [read, `Answer ${questions} under it. You need ${needed} of ${total} right, and you can try again.`, "Tick that you understand it and press Send my answers."];
    }
    case "VERIFY": return [read, "Tick that you understand it and press Acknowledge.", `${checker(details.verifyBy)} then confirms it with you.`];
    case "INFO": return ["Read the policy. Nothing else is asked of you."];
  }
}

/** One sentence for a notice or reminder: what to do once it is open. */
export function nextStepLine(mode: PolicyMode): string {
  switch (mode) {
    case "SIGN": return "Read it, then sign it by typing your name.";
    case "ACKNOWLEDGE": return "Read it, then confirm you understand it and will follow it.";
    case "CONFIRM": return "Read it, then confirm you have read it.";
    case "READ": return "Read it, then press “I have read it”.";
    case "QUIZ": return "Read it, then answer a few questions about it.";
    case "VERIFY": return "Read it and acknowledge it. It is then checked with you.";
    case "INFO": return "Nothing is asked of you.";
  }
}

/** Anything unknown is treated as a signature, the strictest. */
export function parseMode(value: unknown): PolicyMode {
  return POLICY_MODES.find((m) => m === value) ?? "SIGN";
}
export const doneLabel = (mode: unknown) => DONE[parseMode(mode)];
export const askLabel = (mode: unknown) => ASK[parseMode(mode)];

const UNDERSTOOD =
  "I confirm that I have read and understood the contents of this policy and acknowledge my responsibility to comply with its applicable requirements.";

/** The words shown to the person, and kept with their acknowledgement. */
export function statementFor(mode: PolicyMode, title: string, version: number): string {
  switch (mode) {
    case "SIGN": return `I have read ${title} (version ${version}) and I agree to follow it.`;
    case "READ": return `I have read ${title} (version ${version}).`;
    case "CONFIRM": return `I confirm that I have read ${title} (version ${version}).`;
    default: return UNDERSTOOD;
  }
}

export type QuizQuestion = { text: string; options: string[]; answer: number };
/** What the reader's browser gets: never the right answer. */
export type QuizForReader = { text: string; options: string[] }[];

export const MAX_QUESTIONS = 20;

/** Reads questions typed by HR. Says what is wrong in plain words. */
export function parseQuiz(raw: unknown): { ok: true; questions: QuizQuestion[] } | { ok: false; message: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, message: "Add at least one question." };
  if (raw.length > MAX_QUESTIONS) return { ok: false, message: `Use at most ${MAX_QUESTIONS} questions.` };
  const questions: QuizQuestion[] = [];
  for (const [i, item] of raw.entries()) {
    const q = item as { text?: unknown; options?: unknown; answer?: unknown } | null;
    const text = typeof q?.text === "string" ? q.text.trim().slice(0, 500) : "";
    const options = Array.isArray(q?.options) ? q.options.map((o) => (typeof o === "string" ? o.trim().slice(0, 300) : "")) : [];
    if (!text) return { ok: false, message: `Question ${i + 1} is empty.` };
    if (options.length < 2 || options.length > 6 || options.some((o) => !o)) return { ok: false, message: `Question ${i + 1} needs at least two answers, none of them empty.` };
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { ok: false, message: `Question ${i + 1} has the same answer twice.` };
    const answer = Number(q?.answer);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { ok: false, message: `Mark the right answer for question ${i + 1}.` };
    questions.push({ text, options, answer });
  }
  return { ok: true, questions };
}

export function forReader(questions: readonly QuizQuestion[]): QuizForReader {
  return questions.map(({ text, options }) => ({ text, options }));
}

export function scoreQuiz(questions: readonly QuizQuestion[], answers: readonly (number | null)[]): number {
  return questions.filter((q, i) => answers[i] === q.answer).length;
}

/** One reason a person is asked: the policy's own audience, a campaign, or HR directly. */
export type Ask = {
  sinceVersion: number;
  /** Only something done after this counts. */
  countsFrom: Date | null;
  due: string | null;
  required: boolean;
};
export type Acknowledgement = { version: number; signedAt: Date; returnedAt: Date | null; verifyBy: string | null; verifiedAt: Date | null };

export type StandingState = "signed" | "checking" | "waiting" | "overdue";
export type Standing = {
  state: StandingState;
  /** The earliest date still to be met. */
  due: string | null;
  /** Asked, but free not to. Never overdue, never counted. */
  optional: boolean;
};

export function settles(a: Acknowledgement, ask: Ask): boolean {
  return a.returnedAt == null && a.version >= ask.sinceVersion && (ask.countsFrom == null || a.signedAt >= ask.countsFrom);
}

/** Null: nothing is asked of this person and they have done nothing. */
export function standingOf(input: { mode: PolicyMode; asks: readonly Ask[]; done: readonly Acknowledgement[]; today: string }): Standing | null {
  const kept = input.done.filter((d) => d.returnedAt == null);
  const asks = input.mode === "INFO" ? [] : input.asks;
  const open = asks.filter((ask) => !kept.some((d) => settles(d, ask)));
  if (open.length === 0) {
    if (kept.length === 0) return null;
    const latest = kept.reduce((a, b) => (b.signedAt > a.signedAt ? b : a));
    return { state: latest.verifyBy && !latest.verifiedAt ? "checking" : "signed", due: null, optional: false };
  }
  const required = open.filter((a) => a.required);
  const due = required.flatMap((a) => a.due ?? []).sort()[0] ?? null;
  return { state: due && due < input.today ? "overdue" : "waiting", due, optional: required.length === 0 };
}
