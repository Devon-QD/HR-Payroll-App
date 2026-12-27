/**
 * An appraisal on a Workflow Studio route. The workflow decides who does each
 * stage and when. This says what a stage means for the appraisal: which form
 * it opens, what each person may see, and where it stands in short. Pure.
 */
import type { AppraisalAction, AppraisalStageValue, RatingVisibility } from "@/src/modules/appraisals/lib/appraisal-flow";
import type { Stage, WorkflowGraph } from "@/src/modules/governance/lib/model";

export const APPRAISAL_KINDS = [
  { id: "ANNUAL", name: "Annual appraisal", code: "appraisal.annual" },
  { id: "PROBATION", name: "Probation appraisal", code: "appraisal.probation" },
  { id: "CONTRACT", name: "Contract appraisal", code: "appraisal.contract" },
  { id: "FOLLOW_UP", name: "Follow-up appraisal", code: "appraisal.follow_up" },
] as const;
export type AppraisalKind = (typeof APPRAISAL_KINDS)[number]["id"];
export const APPEAL_REQUEST_TYPE = "appraisal.appeal";
export const parseKind = (value: unknown): AppraisalKind | null => APPRAISAL_KINDS.find((k) => k.id === value)?.id ?? null;
export const kindName = (value: string | null | undefined) => APPRAISAL_KINDS.find((k) => k.id === value)?.name ?? null;
/** The kind of request its workflow is chosen by. */
export const appraisalRequestType = (kind: string | null | undefined) => APPRAISAL_KINDS.find((k) => k.id === kind)?.code ?? "appraisal";

/** The supervisor's own evaluation: the first evaluation in the workflow. Any other is a further review. */
export const isMainEvaluation = (graph: WorkflowGraph, stageKey: string | null) => graph.stages.find((s) => s.action === "EVALUATE")?.key === stageKey;

/** Why a workflow cannot carry an appraisal. Null = it can. */
export function appraisalWorkflowProblem(graph: WorkflowGraph): string | null {
  if (!graph.stages.some((s) => s.action === "EVALUATE")) return "has no evaluation stage, so nobody would rate the employee";
  const paper = graph.stages.find((s) => s.needsDocument);
  if (paper) return `asks for a supporting document at "${paper.name}", which appraisals do not have`;
  return null;
}

/** What one person's open stage asks of them. */
export type AppraisalPart = "SELF" | "SUPERVISOR" | "REVIEWER" | "FINALS" | "ANSWER" | "RESPOND" | "SIGN_EMPLOYEE" | "SIGN_SUPERVISOR" | "PLAN" | "STAGE";

export type PartFacts = { supervisorUserId: string | null; /** The employee disagreed and nobody has answered yet. */ unanswered: boolean };

/** `assigneeUserId` is the officer the stage was given to, even when someone covers for them. */
export function partOf(stage: Pick<Stage, "key" | "action" | "selector">, graph: WorkflowGraph, assigneeUserId: string | null, a: PartFacts): AppraisalPart {
  const supervisor = assigneeUserId != null && assigneeUserId === a.supervisorUserId;
  switch (stage.action) {
    case "SELF_ASSESS": return "SELF";
    case "EVALUATE": return isMainEvaluation(graph, stage.key) && (a.supervisorUserId == null || supervisor) ? "SUPERVISOR" : "REVIEWER";
    case "MODERATE": return a.unanswered ? "ANSWER" : "FINALS";
    case "RESPOND": return "RESPOND";
    case "PLAN": return "PLAN";
    case "ACKNOWLEDGE": return stage.selector.kind === "SUBJECT" ? "SIGN_EMPLOYEE" : supervisor ? "SIGN_SUPERVISOR" : "STAGE";
    default: return "STAGE";
  }
}

export const PART_ACTION: Record<AppraisalPart, AppraisalAction> = {
  SELF: "SELF_RATE", SUPERVISOR: "SUPERVISOR_RATE", REVIEWER: "REVIEWER_RATE", FINALS: "FINALISE", ANSWER: "ANSWER_QUERY", RESPOND: "RESPOND",
  SIGN_EMPLOYEE: "EMPLOYEE_SIGN", SIGN_SUPERVISOR: "SUPERVISOR_SIGN", PLAN: "PLAN", STAGE: "SIGN_STAGE",
};

/** To do and the lists know the action and who it is with, not the whole workflow. */
export function listAction(task: { action: string; own: boolean; assigneeUserId: string | null }, a: PartFacts): AppraisalAction {
  const supervisor = task.assigneeUserId != null && task.assigneeUserId === a.supervisorUserId;
  switch (task.action) {
    case "SELF_ASSESS": return "SELF_RATE";
    case "EVALUATE": return supervisor ? "SUPERVISOR_RATE" : "REVIEWER_RATE";
    case "MODERATE": return a.unanswered ? "ANSWER_QUERY" : "FINALISE";
    case "RESPOND": return "RESPOND";
    case "PLAN": return "PLAN";
    case "APPROVE": return "GM_APPROVE";
    case "ACKNOWLEDGE": return task.own ? "EMPLOYEE_SIGN" : supervisor ? "SUPERVISOR_SIGN" : "SIGN_STAGE";
    default: return "SIGN_STAGE";
  }
}

/**
 * Lists, reports and reminders read the short "stage" of an appraisal. For a
 * governed one it is only a copy of where the workflow is. Null = keep it.
 */
export function shortStage(openActions: readonly string[], unanswered: boolean): AppraisalStageValue | null {
  const has = (...actions: string[]) => openActions.some((a) => actions.includes(a));
  if (has("SELF_ASSESS", "EVALUATE")) return "RATING";
  if (has("MODERATE")) return unanswered ? "QUERIED" : "FINALISING";
  if (has("RESPOND")) return "EMPLOYEE_REVIEW";
  if (has("ACKNOWLEDGE")) return "SIGN_OFF";
  if (has("APPROVE", "CERTIFY")) return "GM_APPROVAL";
  return openActions.length ? "HR_REVIEW" : null;
}

export type GovernedSight = {
  /** The person being appraised. */
  own: boolean;
  /** Parts waiting on the viewer now. */
  parts: readonly AppraisalPart[];
  supervisor: boolean;
  /** Self-rating and the supervisor's evaluation are in. */
  bothIn: boolean;
  /** The workflow has brought the result to the employee: to respond, to sign, or finished. */
  shared: boolean;
  /** Final ratings are checked in private before the employee sees anything. */
  privateChecks: boolean;
};

/** Blind while rating. The employee sees results when the workflow brings them, and never what other reviewers wrote. */
export function governedVisibility(s: GovernedSight): RatingVisibility & { reviews: boolean } {
  if (s.own) return { employeeRatings: true, supervisorRatings: s.shared || (s.bothIn && !s.privateChecks), finalRatings: s.shared, reviews: false };
  // Still rating: only their own.
  if (s.parts.includes("REVIEWER")) return { employeeRatings: false, supervisorRatings: false, finalRatings: false, reviews: false };
  const own = s.supervisor || s.parts.includes("SUPERVISOR");
  const open = s.bothIn && !s.parts.includes("SUPERVISOR");
  return { employeeRatings: open, supervisorRatings: open || own, finalRatings: open, reviews: open };
}

export const REVIEW_NOTE_MAX = 4000;
export type AppealStatus = "PENDING" | "UPHELD" | "NOT_UPHELD" | "RETURNED" | "WITHDRAWN" | "NOTED";
export const APPEAL_LABEL: Record<AppealStatus, string> = {
  PENDING: "Waiting for a decision", UPHELD: "Upheld: the ratings changed", NOT_UPHELD: "Not upheld: the ratings stand", RETURNED: "Returned to the employee", WITHDRAWN: "Withdrawn", NOTED: "Recorded: the ratings stand",
};
export const REVISION_LABEL: Record<string, string> = { CHANGED: "Before the final ratings changed", SENT_BACK: "Before it was sent back", APPEAL: "Before the appeal was upheld" };
/** An appeal that was decided is final. One that was returned or withdrawn may be made again. */
export function appealProblem(a: { stage: string | null; appealUntil: Date | null; appeals: readonly { status: string }[] }, now: Date): string | null {
  if (a.stage !== "APPROVED") return "An appraisal can be appealed only after it is finished.";
  if (!a.appealUntil) return "Appeals are not open for this appraisal.";
  if (now > a.appealUntil) return "The time to appeal has passed.";
  if (a.appeals.some((x) => x.status === "PENDING")) return "Your appeal is already waiting for a decision.";
  if (a.appeals.some((x) => !["RETURNED", "WITHDRAWN"].includes(x.status))) return "This appraisal has already been appealed.";
  return null;
}
