/** How the Studio's library files workflows and says what each request uses. Pure and client-safe. */
import { APPRAISAL_KIND_CODES, leaveKinds } from "./contexts";
import type { ContextType, OrgSnapshot, WorkflowGraph } from "./model";
import { contextChain, isLive, resolveRule } from "./rules";

export const CATEGORIES = [
  { id: "leave", name: "Leave", kinds: "Kinds of leave" },
  { id: "appraisal", name: "Appraisals", kinds: "Kinds of appraisal" },
  { id: "other", name: "Other requests", kinds: "Other kinds of request" },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]["id"];
export const isCategory = (v: string): v is CategoryId => CATEGORIES.some((c) => c.id === v);

export function categoryOf(contexts: ReadonlyMap<string, ContextType>, code: string): CategoryId {
  const chain = contextChain(contexts, code);
  return chain.includes("leave") ? "leave" : chain.includes("appraisal") ? "appraisal" : "other";
}

/** What a workflow is used for decides where it is filed. The category chosen for it counts only until then. */
export function filedUnder(contexts: ReadonlyMap<string, ContextType>, family: string, usedFor: readonly string[]): CategoryId[] {
  const used = new Set(usedFor.map((code) => categoryOf(contexts, code)));
  if (!used.size) return [isCategory(family) ? family : "other"];
  return CATEGORIES.map((c) => c.id).filter((id) => used.has(id));
}

export type LibraryState = "PUBLISHED" | "DRAFT" | "ARCHIVED";
type StateOf = { archived: unknown; published: boolean; hasDraft: boolean; submitted: boolean };
export const LIBRARY_VIEWS = [
  { id: "current", name: "Published and drafts" },
  { id: "PUBLISHED", name: "Published" },
  { id: "DRAFT", name: "Drafts" },
  { id: "ARCHIVED", name: "Archived" },
] as const;
export type LibraryView = (typeof LIBRARY_VIEWS)[number]["id"];

/** A published workflow with a newer draft is both. */
export function statesOf(w: StateOf): LibraryState[] {
  if (w.archived) return ["ARCHIVED"];
  return [...(w.published ? ["PUBLISHED" as const] : []), ...(w.hasDraft || w.submitted || !w.published ? ["DRAFT" as const] : [])];
}

export function inLibrary<T extends StateOf & { name: string; description: string | null; uses: readonly string[] }>(rows: readonly T[], view: LibraryView, search = ""): T[] {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((w) => {
    const states = statesOf(w), text = [w.name, w.description, ...w.uses].join(" ").toLowerCase();
    return (view === "current" ? !states.includes("ARCHIVED") : states.includes(view)) && words.every((x) => text.includes(x));
  });
}

/** Requests that do not run on a workflow yet, whatever rule names them. */
const NOT_CONNECTED = new Set(["overtime", "assets", "procurement", "finance"]);
/** These use a workflow only when they have one of their own. */
const WITHOUT_ONE: Record<string, string> = {
  "leave.change": "Follows the leave type",
  "leave.cancellation": "Works without one",
  "leave.return": "Works without one",
  "leave.notice": "Not offered until it has one",
  "leave.sick.classify": "Works without one",
  "leave.sick.exception": "Needs one before it can be asked for",
  "inventory.request": "Works without one",
  "expense.claim": "Goes to the direct supervisor",
  "registry.requisition": "Goes to the direct supervisor",
  "appraisal.appeal": "No appeals until it has one",
};

export type KindRow = {
  code: string; name: string; category: CategoryId;
  /** What most people get. Null = no workflow for the whole organisation. */
  templateId: string | null;
  note: string | null;
  /** Rules that send some people to another workflow. */
  exceptions: number;
};

/** Every kind of request in the library, with the workflow it uses across the organisation. */
export function kindRows(org: Pick<OrgSnapshot, "rules" | "contexts">, at: Date): KindRow[] {
  const inherits = new Set([...leaveKinds(org, true), ...APPRAISAL_KIND_CODES]);
  const scope = { scopes: [{ type: "ORGANIZATION" as const, id: null }] };
  const codes = [...inherits, ...Object.keys(WITHOUT_ONE), ...NOT_CONNECTED];
  return codes.flatMap((code): KindRow[] => {
    const context = org.contexts.get(code);
    if (!context) return [];
    const base = { code, name: context.name, category: categoryOf(org.contexts, code) };
    if (NOT_CONNECTED.has(code)) return [{ ...base, templateId: null, note: "Does not run on a workflow yet", exceptions: 0 }];
    const own = inherits.has(code) ? org : { ...org, rules: org.rules.filter((r) => r.contextCode === code) };
    const found = resolveRule(own, { kind: "WORKFLOW", contextCode: code, scope, at });
    const best = found.status === "FOUND" ? found.match.rule : null;
    const chain = inherits.has(code) ? contextChain(org.contexts, code) : [code];
    const exceptions = own.rules.filter((r) => r.kind === "WORKFLOW" && r.scopeType !== "ORGANIZATION" && chain.includes(r.contextCode) && r.templateId !== best?.templateId && isLive(r, at)).length;
    const note = found.status === "CONFLICT" ? "Two rules disagree. End one of them"
      : best ? (best.contextCode === code ? null : `Follows ${org.contexts.get(best.contextCode)?.name ?? best.contextCode}`)
      : (WITHOUT_ONE[code] ?? (exceptions ? "Only for some people" : "No workflow"));
    return [{ ...base, templateId: best?.templateId ?? null, note, exceptions }];
  });
}

/** The version a person means by "this workflow": the one being worked on, then the live one. */
export function shownVersion<T extends { status: string }>(newestFirst: readonly T[]): T | undefined {
  for (const status of ["DRAFT", "SUBMITTED", "SCHEDULED", "ACTIVE"]) { const v = newestFirst.find((x) => x.status === status); if (v) return v; }
  return newestFirst[0];
}

/** "Copy of X", numbered when that is taken. */
export function copyName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  for (let n = 1; ; n += 1) {
    const end = n > 1 ? ` (${n})` : "";
    const next = `${`Copy of ${name}`.slice(0, 120 - end.length)}${end}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** Ways back that the drawing shows: from a stage to an earlier one. */
export const waysBack = (graph: WorkflowGraph) => graph.stages.flatMap((s) => (s.sendBackTo ?? []).filter((k) => graph.stages.some((x) => x.key === k)).map((to) => ({ from: s.key, to })));
