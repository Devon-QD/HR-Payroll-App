/**
 * An approval policy as a sentence: "The direct supervisor acknowledges, the
 * General Manager approves." It is stored as an ordinary workflow, so history,
 * open requests and the Studio all keep working. A workflow a sentence cannot
 * say reads as null and stays with the Studio. Pure and client-safe.
 */
import { asLinear, linearGraph } from "./graph";
import { newStage } from "./graph-edit";
import type { OrgSnapshot, Stage, StageSelector, WorkflowGraph } from "./model";

export const SENTENCE_VERBS = ["ACKNOWLEDGE", "RECOMMEND", "APPROVE"] as const;
export type SentenceVerb = (typeof SENTENCE_VERBS)[number];
export const VERB_LABEL: Record<SentenceVerb, string> = { ACKNOWLEDGE: "acknowledges", RECOMMEND: "recommends", APPROVE: "approves" };
const STAGE_NAME: Record<SentenceVerb, string> = { ACKNOWLEDGE: "Acknowledgement", RECOMMEND: "Recommendation", APPROVE: "Approval" };

/** A place on the employee's own line, or an office. Never a name that has to be changed for each person. */
export type Place = { kind: "SUPERVISOR" } | { kind: "NEXT_UP" } | { kind: "SENIOR" } | { kind: "HEAD" } | { kind: "POSITION"; positionId: string } | { kind: "PERMISSION"; code: string };

export type SentenceStep = {
  /** The stage it came from, so what was set on it is kept. */
  key: string | null;
  verb: SentenceVerb;
  who: Place;
  /** Working on without an answer, in days. Null = it waits. */
  moveOnDays: number | null;
};
export type Sentence = { steps: SentenceStep[]; tellBetween: boolean; reminderDays: number | null };

export const MAX_SENTENCE_STEPS = 5;
export const EMPTY_SENTENCE: Sentence = { steps: [{ key: null, verb: "APPROVE", who: { kind: "SUPERVISOR" }, moveOnDays: null }], tellBetween: false, reminderDays: 2 };

function placeOf(s: StageSelector): Place | null {
  switch (s.kind) {
    case "RELATIONSHIP": return s.contextCode ? null : s.level === 1 ? { kind: "SUPERVISOR" } : s.level === 2 ? { kind: "NEXT_UP" } : null;
    case "SENIOR": return { kind: "SENIOR" };
    case "DEPARTMENT_HEAD": return { kind: "HEAD" };
    case "POSITION": return { kind: "POSITION", positionId: s.positionId };
    case "CAPABILITY": return { kind: "PERMISSION", code: s.capabilityCode };
    default: return null;
  }
}

export function selectorFor(p: Place): StageSelector {
  switch (p.kind) {
    case "SUPERVISOR": return { kind: "RELATIONSHIP", contextCode: null, level: 1 };
    case "NEXT_UP": return { kind: "RELATIONSHIP", contextCode: null, level: 2 };
    case "SENIOR": return { kind: "SENIOR" };
    case "HEAD": return { kind: "DEPARTMENT_HEAD" };
    case "POSITION": return { kind: "POSITION", positionId: p.positionId };
    case "PERMISSION": return { kind: "CAPABILITY", capabilityCode: p.code };
  }
}

const days = (hours: number | null) => (hours == null ? null : hours / 24);
const whole = (hours: number | null) => hours == null || hours % 24 === 0;

/** Null when the workflow does something a sentence cannot say. Nothing is dropped quietly. */
export function sentenceOf(graph: WorkflowGraph): Sentence | null {
  const line = asLinear(graph);
  if (!line?.length || line.length > MAX_SENTENCE_STEPS) return null;
  const steps: SentenceStep[] = [];
  let tellBetween = false;
  for (const s of line) {
    const who = placeOf(s.selector), verb = SENTENCE_VERBS.find((v) => v === s.action);
    const tells = s.alsoTell ?? [];
    const plain = s.mandatory && !s.independent && !s.condition && !s.fallback && !s.sendBackTo?.length && !s.needsNote && !s.needsDocument && !s.privateNotes && !s.waitForOfficer && !s.notifyEmployee && tells.every((t) => t.kind === "BETWEEN");
    if (!who || !verb || !plain || !whole(s.escalateAfterHours) || !whole(s.reminderAfterHours)) return null;
    tellBetween ||= tells.length > 0;
    steps.push({ key: s.key, verb, who, moveOnDays: days(s.escalateAfterHours) });
  }
  // One waiting time is said for all of them.
  const reminders = new Set(line.map((s) => s.reminderAfterHours));
  return reminders.size > 1 ? null : { steps, tellBetween, reminderDays: days(line[0]!.reminderAfterHours) };
}

/** The workflow for a sentence. Stages that stay keep their key and name, so reports still line up. */
export function graphOf(sentence: Sentence, before: WorkflowGraph | null = null): WorkflowGraph {
  const empty: WorkflowGraph = { version: 1, stages: [], transitions: [] };
  const used = new Set<string>(), taken = new Set(sentence.steps.flatMap((s) => s.key ?? []));
  const stages = sentence.steps.map((step, i): Stage => {
    const old = step.key && !used.has(step.key) ? before?.stages.find((s) => s.key === step.key) : undefined;
    let key = old?.key ?? "", n = i + 1;
    while (!key || used.has(key)) { const next = `stage${n}`; key = taken.has(next) || used.has(next) ? "" : next; n += 1; }
    used.add(key);
    return {
      ...newStage(empty), key,
      name: old && old.action === step.verb ? old.name : STAGE_NAME[step.verb],
      action: step.verb, selector: selectorFor(step.who),
      reminderAfterHours: sentence.reminderDays == null ? null : sentence.reminderDays * 24,
      escalateAfterHours: step.moveOnDays == null ? null : step.moveOnDays * 24,
      ...(i === 0 && sentence.tellBetween ? { alsoTell: [{ kind: "BETWEEN" as const }] } : {}),
    };
  });
  return linearGraph(stages);
}

/** Read what a browser sent. Null when it is not a sentence. */
export function parseSentence(value: unknown): Sentence | null {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (!v || !Array.isArray(v.steps) || !v.steps.length || v.steps.length > MAX_SENTENCE_STEPS) return null;
  const wait = (x: unknown) => { const n = Number(x); return x == null || x === "" || !Number.isFinite(n) || n <= 0 ? null : Math.min(60, Math.max(1, Math.round(n))); };
  const steps: SentenceStep[] = [];
  for (const raw of v.steps) {
    const s = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}, w = s.who && typeof s.who === "object" ? (s.who as Record<string, unknown>) : {};
    const verb = SENTENCE_VERBS.find((x) => x === s.verb);
    const id = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 100) : null);
    const who: Place | null =
      w.kind === "SUPERVISOR" || w.kind === "NEXT_UP" || w.kind === "SENIOR" || w.kind === "HEAD" ? { kind: w.kind }
      : w.kind === "POSITION" && id(w.positionId) ? { kind: "POSITION", positionId: id(w.positionId)! }
      : w.kind === "PERMISSION" && id(w.code) ? { kind: "PERMISSION", code: id(w.code)! } : null;
    if (!verb || !who) return null;
    steps.push({ key: id(s.key), verb, who, moveOnDays: wait(s.moveOnDays) });
  }
  return { steps, tellBetween: v.tellBetween === true, reminderDays: wait(v.reminderDays) };
}

const MANAGERS: Record<string, string> = { "leave.manage": "HR", "people.manage": "HR", "payroll.manage": "Payroll", "registry.manage": "A Registry manager", "inventory.issue": "The stores officer" };
export const managersName = (code: string): string | null => MANAGERS[code] ?? null;
/** "The direct supervisor", "The General Manager", "HR". */
export function placeText(p: Place, org: Pick<OrgSnapshot, "positions"> | { positions: { get(id: string): { title: string } | undefined } }): string {
  switch (p.kind) {
    case "SUPERVISOR": return "The direct supervisor";
    case "NEXT_UP": return "The next person above the supervisor";
    case "SENIOR": return "The senior manager";
    case "HEAD": return "The department head";
    case "POSITION": { const title = org.positions.get(p.positionId)?.title; return title ? `The ${title}` : "A position that no longer exists"; }
    case "PERMISSION": return MANAGERS[p.code] ?? `Anyone with ${p.code}`;
  }
}

/** The whole policy in words. */
export function sentenceText(s: Sentence, org: Parameters<typeof placeText>[1]): string {
  const parts = s.steps.map((x) => `${placeText(x.who, org)} ${VERB_LABEL[x.verb]}`);
  if (s.tellBetween) parts.splice(1, 0, "Others in between are told");
  return `${parts.map((p, i) => (i && !/^[A-Z]{2}/.test(p) ? p[0]!.toLowerCase() + p.slice(1) : p)).join(", then ")}.`;
}
