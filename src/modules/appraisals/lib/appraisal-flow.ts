/**
 * Who may do what, and when, in a round appraisal. Pure and client-safe.
 *
 * RATING          employee and supervisor rate separately (blind)
 * FINALISING      both submitted: ratings side by side, the supervisor sets the finals
 * EMPLOYEE_REVIEW the employee sees the finals: accepts, or raises one query
 * QUERIED         the supervisor answers (adjust or keep, with a comment)
 * SIGN_OFF        the employee acknowledges (not "agrees") and the supervisor signs
 * HR_REVIEW       HR reviews (Settings → Approval routes)
 * GM_APPROVAL     the General Manager approves
 * APPROVED        locked; the printable copy is on the employee file
 *
 * HR and the General Manager can return it to the supervisor (back to
 * FINALISING; sign-offs are cleared, the one query stays used).
 */

export const APPRAISAL_STAGES = [
  "RATING",
  "FINALISING",
  "EMPLOYEE_REVIEW",
  "QUERIED",
  "SIGN_OFF",
  "HR_REVIEW",
  "GM_APPROVAL",
  "APPROVED",
  "CANCELLED",
] as const;

export type AppraisalStageValue = (typeof APPRAISAL_STAGES)[number];

export const STAGE_LABEL: Record<AppraisalStageValue, string> = {
  RATING: "Rating",
  FINALISING: "Supervisor finalising",
  EMPLOYEE_REVIEW: "Employee review",
  QUERIED: "Query with supervisor",
  SIGN_OFF: "Signing",
  HR_REVIEW: "HR review",
  GM_APPROVAL: "General Manager approval",
  APPROVED: "Approved",
  CANCELLED: "Cancelled",
};

export const STAGE_TONE: Record<AppraisalStageValue, "warning" | "info" | "success" | "secondary" | "destructive"> = {
  RATING: "info",
  FINALISING: "info",
  EMPLOYEE_REVIEW: "warning",
  QUERIED: "warning",
  SIGN_OFF: "info",
  HR_REVIEW: "info",
  GM_APPROVAL: "info",
  APPROVED: "success",
  CANCELLED: "secondary",
};

export function isAppraisalStage(value: unknown): value is AppraisalStageValue {
  return typeof value === "string" && (APPRAISAL_STAGES as readonly string[]).includes(value);
}

/** Position in the flow (CANCELLED sorts last). */
export function stageIndex(stage: AppraisalStageValue): number {
  return APPRAISAL_STAGES.indexOf(stage);
}

export function isAtOrAfter(stage: AppraisalStageValue, than: AppraisalStageValue): boolean {
  if (stage === "CANCELLED") return false;
  return stageIndex(stage) >= stageIndex(than);
}

/**
 * employee / supervisor: the two parties. hr: HR with people.manage (sees it,
 * can change the supervisor or cancel). hr_reviewer: whoever the route's HR
 * step goes to. gm: whoever the route's final step goes to.
 */
export type ViewerRole = "employee" | "supervisor" | "hr" | "hr_reviewer" | "gm" | /** Has, or had, a stage of it in Workflow Studio. */ "reviewer";

export type Viewer = {
  userId: string;
  employeeId: string | null;
  /** Holds people.manage. */
  isHr: boolean;
  /** The route's HR step goes to them (see {@link holdsRouteStep}). */
  isHrReviewer?: boolean;
  /** The route's final step goes to them. */
  isFinalApprover?: boolean;
};

/** A resolved route step: one person, or anyone holding a permission. */
export type RouteHolder = { userId: string | null; capabilityCode: string | null };

export function holdsRouteStep(step: RouteHolder | null | undefined, viewer: { userId: string; permissions: readonly string[] }): boolean {
  if (!step) return false;
  if (step.userId) return step.userId === viewer.userId;
  return step.capabilityCode != null && viewer.permissions.includes(step.capabilityCode);
}

export type FlowFacts = {
  stage: AppraisalStageValue;
  employeeId: string;
  supervisorUserId: string | null;
  employeeSubmitted: boolean;
  supervisorSubmitted: boolean;
  queryRaised: boolean;
  queryAnswered: boolean;
  employeeSigned: boolean;
  supervisorSigned: boolean;
};

/**
 * The viewer's roles on this appraisal. Confidential: nobody else sees it.
 * HR looking at their own appraisal is only the employee there.
 */
export function rolesFor(viewer: Viewer, facts: Pick<FlowFacts, "employeeId" | "supervisorUserId">): ViewerRole[] {
  const isSubject = viewer.employeeId != null && viewer.employeeId === facts.employeeId;
  if (isSubject) return ["employee"];
  const roles: ViewerRole[] = [];
  if (facts.supervisorUserId === viewer.userId) roles.push("supervisor");
  if (viewer.isHr) roles.push("hr");
  if (viewer.isHrReviewer) roles.push("hr_reviewer");
  if (viewer.isFinalApprover) roles.push("gm");
  return roles;
}

export function canView(roles: readonly ViewerRole[]): boolean {
  return roles.length > 0;
}

export type AppraisalAction =
  | "SELF_RATE"
  | "SUPERVISOR_RATE"
  | "FINALISE"
  | "ACCEPT"
  | "QUERY"
  | "ANSWER_QUERY"
  | "EMPLOYEE_SIGN"
  | "SUPERVISOR_SIGN"
  | "HR_APPROVE"
  | "GM_APPROVE"
  | "RETURN"
  // Only on a Workflow Studio route.
  | "REVIEWER_RATE"
  | "RESPOND"
  | "PLAN"
  | "SIGN_STAGE"
  | "DECIDE_APPEAL"
  | "CHANGE_SUPERVISOR"
  | "CANCEL"
  | "DELETE";

export const ACTION_LABEL: Record<AppraisalAction, string> = {
  SELF_RATE: "Rate yourself",
  SUPERVISOR_RATE: "Rate as supervisor",
  FINALISE: "Set the final ratings",
  ACCEPT: "Accept the ratings",
  QUERY: "Raise a query",
  ANSWER_QUERY: "Answer the query",
  EMPLOYEE_SIGN: "Acknowledge and sign",
  SUPERVISOR_SIGN: "Sign as supervisor",
  HR_APPROVE: "Complete HR review",
  GM_APPROVE: "Approve",
  RETURN: "Return to supervisor",
  REVIEWER_RATE: "Rate as reviewer",
  RESPOND: "Respond to the ratings",
  PLAN: "Agree the development plan",
  SIGN_STAGE: "Review and sign",
  DECIDE_APPEAL: "Decide the appeal",
  CHANGE_SUPERVISOR: "Change supervisor",
  CANCEL: "Cancel appraisal",
  DELETE: "Delete appraisal",
};

/** Actions that ask the person to do something (To do), not admin tools. */
export const TODO_ACTIONS: readonly AppraisalAction[] = [
  "SELF_RATE",
  "SUPERVISOR_RATE",
  "FINALISE",
  "ACCEPT",
  "ANSWER_QUERY",
  "EMPLOYEE_SIGN",
  "SUPERVISOR_SIGN",
  "HR_APPROVE",
  "GM_APPROVE",
  "REVIEWER_RATE",
  "RESPOND",
  "PLAN",
  "SIGN_STAGE",
  "DECIDE_APPEAL",
];

export function actionsFor(roles: readonly ViewerRole[], facts: FlowFacts): AppraisalAction[] {
  const has = (role: ViewerRole) => roles.includes(role);
  const out: AppraisalAction[] = [];
  const s = facts.stage;
  if (has("employee") && s === "RATING" && !facts.employeeSubmitted) out.push("SELF_RATE");
  if (has("supervisor") && s === "RATING" && !facts.supervisorSubmitted) out.push("SUPERVISOR_RATE");
  if (has("supervisor") && s === "FINALISING") out.push("FINALISE");
  if (has("employee") && s === "EMPLOYEE_REVIEW") {
    out.push("ACCEPT");
    if (!facts.queryRaised) out.push("QUERY");
  }
  if (has("supervisor") && s === "QUERIED") out.push("ANSWER_QUERY");
  if (has("employee") && s === "SIGN_OFF" && !facts.employeeSigned) out.push("EMPLOYEE_SIGN");
  if (has("supervisor") && s === "SIGN_OFF" && !facts.supervisorSigned) out.push("SUPERVISOR_SIGN");
  // A reviewer who was the supervisor would be checking their own work.
  const reviewsHr = has("hr_reviewer") && !has("supervisor") && s === "HR_REVIEW";
  if (reviewsHr) out.push("HR_APPROVE");
  if (has("gm") && s === "GM_APPROVAL") out.push("GM_APPROVE");
  if (reviewsHr || (has("gm") && s === "GM_APPROVAL")) out.push("RETURN");
  if (has("hr") && (s === "RATING" || s === "FINALISING")) out.push("CHANGE_SUPERVISOR");
  if (has("hr") && s !== "APPROVED" && s !== "CANCELLED") out.push("CANCEL");
  // HR may delete at any stage (to start one over, or clear test data). Never
  // their own: rolesFor gives the subject only the employee role.
  if (has("hr")) out.push("DELETE");
  return out;
}

export function todoActions(roles: readonly ViewerRole[], facts: FlowFacts): AppraisalAction[] {
  return actionsFor(roles, facts).filter((a) => TODO_ACTIONS.includes(a));
}

export type FlowEvent =
  | { type: "EMPLOYEE_SUBMITTED" }
  | { type: "SUPERVISOR_SUBMITTED" }
  | { type: "FINALISED" }
  | { type: "ACCEPTED" }
  | { type: "QUERIED" }
  | { type: "QUERY_ANSWERED" }
  | { type: "EMPLOYEE_SIGNED" }
  | { type: "SUPERVISOR_SIGNED" }
  | { type: "HR_APPROVED" }
  | { type: "GM_APPROVED" }
  | { type: "RETURNED" }
  | { type: "CANCELLED" };

export type Transition = { ok: true; stage: AppraisalStageValue } | { ok: false; message: string };

const NOT_NOW = (what: string): Transition => ({ ok: false, message: `${what} is not possible at this stage. Reload the page to see where it is.` });

/**
 * The stage after an event, or why the event is not allowed now. Callers
 * also check the actor with {@link actionsFor}.
 */
export function nextStage(facts: FlowFacts, event: FlowEvent): Transition {
  const s = facts.stage;
  switch (event.type) {
    case "EMPLOYEE_SUBMITTED":
      if (s !== "RATING" || facts.employeeSubmitted) return NOT_NOW("Submitting a self-rating");
      return { ok: true, stage: facts.supervisorSubmitted ? "FINALISING" : "RATING" };
    case "SUPERVISOR_SUBMITTED":
      if (s !== "RATING" || facts.supervisorSubmitted) return NOT_NOW("Submitting the supervisor's rating");
      return { ok: true, stage: facts.employeeSubmitted ? "FINALISING" : "RATING" };
    case "FINALISED":
      if (s !== "FINALISING") return NOT_NOW("Finalising");
      return { ok: true, stage: "EMPLOYEE_REVIEW" };
    case "ACCEPTED":
      if (s !== "EMPLOYEE_REVIEW") return NOT_NOW("Accepting");
      return { ok: true, stage: "SIGN_OFF" };
    case "QUERIED":
      if (s !== "EMPLOYEE_REVIEW") return NOT_NOW("Raising a query");
      if (facts.queryRaised) return { ok: false, message: "A query has already been raised and answered for this appraisal." };
      return { ok: true, stage: "QUERIED" };
    case "QUERY_ANSWERED":
      if (s !== "QUERIED") return NOT_NOW("Answering the query");
      // One round only: after the answer, the employee acknowledges.
      return { ok: true, stage: "SIGN_OFF" };
    case "EMPLOYEE_SIGNED":
      if (s !== "SIGN_OFF" || facts.employeeSigned) return NOT_NOW("Signing");
      return { ok: true, stage: facts.supervisorSigned ? "HR_REVIEW" : "SIGN_OFF" };
    case "SUPERVISOR_SIGNED":
      if (s !== "SIGN_OFF" || facts.supervisorSigned) return NOT_NOW("Signing");
      return { ok: true, stage: facts.employeeSigned ? "HR_REVIEW" : "SIGN_OFF" };
    case "HR_APPROVED":
      if (s !== "HR_REVIEW") return NOT_NOW("HR review");
      return { ok: true, stage: "GM_APPROVAL" };
    case "GM_APPROVED":
      if (s !== "GM_APPROVAL") return NOT_NOW("Approval");
      return { ok: true, stage: "APPROVED" };
    case "RETURNED":
      if (s !== "HR_REVIEW" && s !== "GM_APPROVAL") return NOT_NOW("Returning");
      return { ok: true, stage: "FINALISING" };
    case "CANCELLED":
      if (s === "APPROVED" || s === "CANCELLED") return NOT_NOW("Cancelling");
      return { ok: true, stage: "CANCELLED" };
  }
}

/** Map an action to the event it raises (RETURN, CANCEL and CHANGE_SUPERVISOR aside). */
export const ACTION_EVENT: Partial<Record<AppraisalAction, FlowEvent["type"]>> = {
  SELF_RATE: "EMPLOYEE_SUBMITTED",
  SUPERVISOR_RATE: "SUPERVISOR_SUBMITTED",
  FINALISE: "FINALISED",
  ACCEPT: "ACCEPTED",
  QUERY: "QUERIED",
  ANSWER_QUERY: "QUERY_ANSWERED",
  EMPLOYEE_SIGN: "EMPLOYEE_SIGNED",
  SUPERVISOR_SIGN: "SUPERVISOR_SIGNED",
  HR_APPROVE: "HR_APPROVED",
  GM_APPROVE: "GM_APPROVED",
  RETURN: "RETURNED",
  CANCEL: "CANCELLED",
};

/** Is the actor allowed this action now? (Roles + stage.) */
export function mayAct(roles: readonly ViewerRole[], facts: FlowFacts, action: AppraisalAction): boolean {
  return actionsFor(roles, facts).includes(action);
}

export type RatingVisibility = {
  /** The employee's own self-ratings. */
  employeeRatings: boolean;
  supervisorRatings: boolean;
  finalRatings: boolean;
};

/**
 * Blind rating: neither side sees the other's ratings until both have
 * submitted. Each sees their own. Final ratings are shown to the employee,
 * HR and the GM once the supervisor has finalised.
 */
export function ratingVisibility(roles: readonly ViewerRole[], facts: FlowFacts): RatingVisibility {
  const both = facts.employeeSubmitted && facts.supervisorSubmitted;
  const finalised = isAtOrAfter(facts.stage, "EMPLOYEE_REVIEW") || (facts.stage === "CANCELLED" && both);
  const out: RatingVisibility = { employeeRatings: false, supervisorRatings: false, finalRatings: false };
  for (const role of roles) {
    if (role === "employee") {
      out.employeeRatings = true;
      if (both) out.supervisorRatings = true;
      if (finalised) out.finalRatings = true;
    } else if (role === "supervisor") {
      out.supervisorRatings = true;
      if (both) {
        out.employeeRatings = true;
        out.finalRatings = true;
      }
    } else {
      if (both) {
        out.employeeRatings = true;
        out.supervisorRatings = true;
      }
      if (finalised) out.finalRatings = true;
    }
  }
  return out;
}

/** Who the appraisal is waiting on, in words. */
export function waitingOn(facts: FlowFacts): string {
  switch (facts.stage) {
    case "RATING": {
      const left = [!facts.employeeSubmitted ? "the employee" : null, !facts.supervisorSubmitted ? "the supervisor" : null].filter(Boolean);
      return left.length ? `Waiting for ${left.join(" and ")} to rate` : "Ready to finalise";
    }
    case "FINALISING":
      return "Waiting for the supervisor to set the final ratings";
    case "EMPLOYEE_REVIEW":
      return "Waiting for the employee to accept or query";
    case "QUERIED":
      return "Waiting for the supervisor to answer the query";
    case "SIGN_OFF": {
      const left = [!facts.employeeSigned ? "the employee" : null, !facts.supervisorSigned ? "the supervisor" : null].filter(Boolean);
      return `Waiting for ${left.join(" and ")} to sign`;
    }
    case "HR_REVIEW":
      return "Waiting for HR review";
    case "GM_APPROVAL":
      return "Waiting for the General Manager";
    case "APPROVED":
      return "Approved and locked";
    case "CANCELLED":
      return "Cancelled";
  }
}

// ---------------------------------------------------------------------------
// Reminders (before the due date)
// ---------------------------------------------------------------------------

export const REMINDER_DAYS_BEFORE = [7, 3, 1] as const;

export type ReminderTarget = "employee" | "supervisor";

export type Reminder = { target: ReminderTarget; key: string; dueDate: string; daysLeft: number };

function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const to = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

/** Keys already sent, stored as "a,b,c" on the appraisal. */
export function parseSentKeys(value: string | null | undefined): Set<string> {
  return new Set((value ?? "").split(",").map((k) => k.trim()).filter(Boolean));
}

export function joinSentKeys(keys: Iterable<string>): string {
  // Keep the column small: the most recent 20 keys are plenty.
  return [...keys].slice(-20).join(",");
}

/**
 * Reminders due today: 7, 3 and 1 days before each due date, and once on
 * the day it falls overdue. Each is sent once (by key).
 */
export function remindersDue(input: {
  stage: AppraisalStageValue;
  employeeSubmitted: boolean;
  supervisorSubmitted: boolean;
  employeeSigned: boolean;
  supervisorSigned: boolean;
  selfDueDate: string | null;
  supervisorDueDate: string | null;
  completeByDate: string | null;
  today: string;
  sent: Set<string>;
}): Reminder[] {
  const pending: { target: ReminderTarget; step: string; due: string | null }[] = [];
  if (input.stage === "RATING") {
    if (!input.employeeSubmitted) pending.push({ target: "employee", step: "self", due: input.selfDueDate });
    if (!input.supervisorSubmitted) pending.push({ target: "supervisor", step: "rate", due: input.supervisorDueDate });
  } else if (input.stage === "FINALISING") {
    pending.push({ target: "supervisor", step: "final", due: input.supervisorDueDate });
  } else if (input.stage === "EMPLOYEE_REVIEW") {
    pending.push({ target: "employee", step: "review", due: input.completeByDate });
  } else if (input.stage === "QUERIED") {
    pending.push({ target: "supervisor", step: "query", due: input.completeByDate });
  } else if (input.stage === "SIGN_OFF") {
    if (!input.employeeSigned) pending.push({ target: "employee", step: "sign", due: input.completeByDate });
    if (!input.supervisorSigned) pending.push({ target: "supervisor", step: "sign", due: input.completeByDate });
  }
  const out: Reminder[] = [];
  for (const p of pending) {
    if (!p.due) continue;
    const daysLeft = daysBetween(input.today, p.due);
    let key: string | null = null;
    if ((REMINDER_DAYS_BEFORE as readonly number[]).includes(daysLeft)) key = `${p.target}:${p.step}:${daysLeft}`;
    else if (daysLeft < 0) key = `${p.target}:${p.step}:overdue`;
    if (key && !input.sent.has(key)) out.push({ target: p.target, key, dueDate: p.due.slice(0, 10), daysLeft });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Input checks shared by the actions
// ---------------------------------------------------------------------------

export const QUERY_REASON_MIN = 10;
export const TEXT_MAX = 4000;

export function checkQueryReason(reason: string): string | null {
  const r = reason.trim();
  if (r.length < QUERY_REASON_MIN) return `Explain the query in at least ${QUERY_REASON_MIN} characters.`;
  if (r.length > TEXT_MAX) return `Keep it under ${TEXT_MAX} characters.`;
  return null;
}

export function checkQueryAnswer(input: { outcome: string; response: string }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.outcome !== "ADJUSTED" && input.outcome !== "KEPT") errors.queryOutcome = "Choose whether you adjusted or kept the ratings.";
  if (input.response.trim().length < 5) errors.queryResponse = "Add a comment for the employee.";
  if (input.response.length > TEXT_MAX) errors.queryResponse = `Keep it under ${TEXT_MAX} characters.`;
  return errors;
}

export const EMPLOYEE_ACKNOWLEDGEMENT =
  "I have read this appraisal and discussed it with my supervisor. Signing acknowledges it; it does not mean I agree with every rating.";
export const SUPERVISOR_DECLARATION = "I confirm this appraisal is a fair record of the review I held with the employee.";
