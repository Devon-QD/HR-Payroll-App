/**
 * Pure rules for disciplinary and grievance cases (no Prisma): labels,
 * stages, outcomes, live warnings, who may see a case, and form checks.
 * Client-safe.
 */

export const CASES_PERMISSION = "cases.manage";

export type CaseType = "DISCIPLINARY" | "GRIEVANCE";
export type CaseStage = "REPORTED" | "INVESTIGATION" | "HEARING" | "OUTCOME" | "APPEAL" | "CLOSED" | "WITHDRAWN";
export type CaseOutcome =
  | "NO_ACTION"
  | "VERBAL_WARNING"
  | "FIRST_WRITTEN_WARNING"
  | "FINAL_WRITTEN_WARNING"
  | "DISMISSAL"
  | "UPHELD"
  | "PARTLY_UPHELD"
  | "NOT_UPHELD";
export type AppealResult = "UPHELD" | "VARIED" | "OVERTURNED";
export type CaseEntryKind = "NOTE" | "MEETING" | "STAGE" | "OUTCOME" | "APPEAL" | "DOCUMENT" | "EMPLOYEE";

export const CASE_TYPE_LABEL: Record<CaseType, string> = {
  DISCIPLINARY: "Disciplinary",
  GRIEVANCE: "Grievance",
};

export const CASE_STAGE_LABEL: Record<CaseStage, string> = {
  REPORTED: "Reported",
  INVESTIGATION: "Investigation",
  HEARING: "Hearing",
  OUTCOME: "Outcome given",
  APPEAL: "Appeal",
  CLOSED: "Closed",
  WITHDRAWN: "Withdrawn",
};

export const CASE_STAGE_TONE: Record<CaseStage, "info" | "warning" | "success" | "neutral"> = {
  REPORTED: "info",
  INVESTIGATION: "warning",
  HEARING: "warning",
  OUTCOME: "info",
  APPEAL: "warning",
  CLOSED: "success",
  WITHDRAWN: "neutral",
};

/** The steps every case goes through, for the progress strip. */
export const CASE_STAGE_ORDER: CaseStage[] = ["REPORTED", "INVESTIGATION", "HEARING", "OUTCOME", "APPEAL", "CLOSED"];

export const CASE_OUTCOME_LABEL: Record<CaseOutcome, string> = {
  NO_ACTION: "No action",
  VERBAL_WARNING: "Verbal warning",
  FIRST_WRITTEN_WARNING: "First written warning",
  FINAL_WRITTEN_WARNING: "Final written warning",
  DISMISSAL: "Dismissal",
  UPHELD: "Upheld",
  PARTLY_UPHELD: "Partly upheld",
  NOT_UPHELD: "Not upheld",
};

export const APPEAL_RESULT_LABEL: Record<AppealResult, string> = {
  UPHELD: "Decision stands",
  VARIED: "Decision changed",
  OVERTURNED: "Decision overturned",
};

export const OUTCOMES_BY_TYPE: Record<CaseType, CaseOutcome[]> = {
  DISCIPLINARY: ["NO_ACTION", "VERBAL_WARNING", "FIRST_WRITTEN_WARNING", "FINAL_WRITTEN_WARNING", "DISMISSAL"],
  GRIEVANCE: ["UPHELD", "PARTLY_UPHELD", "NOT_UPHELD"],
};

export const CATEGORIES_BY_TYPE: Record<CaseType, string[]> = {
  DISCIPLINARY: ["Conduct", "Attendance and timekeeping", "Performance", "Health and safety", "Misuse of property or systems", "Other"],
  GRIEVANCE: ["Bullying or harassment", "Discrimination", "Pay or benefits", "Working conditions", "Workload or hours", "Management decision", "Other"],
};

export const SEVERITY_LABEL = { MINOR: "Minor", SERIOUS: "Serious", GROSS: "Gross misconduct" } as const;
export type CaseSeverity = keyof typeof SEVERITY_LABEL;

/** How long each warning stays live, in months (the usual practice). */
export const WARNING_MONTHS: Partial<Record<CaseOutcome, number>> = {
  VERBAL_WARNING: 6,
  FIRST_WRITTEN_WARNING: 6,
  FINAL_WRITTEN_WARNING: 12,
};

/** Days after an outcome in which the employee may appeal. */
export const APPEAL_WINDOW_DAYS = 14;

export function isWarning(outcome: CaseOutcome | null | undefined): boolean {
  return Boolean(outcome && WARNING_MONTHS[outcome]);
}

/** ISO date a warning given on `decidedOn` (ISO date) stops being live. */
export function warningExpiry(outcome: CaseOutcome, decidedOn: string): string | null {
  const months = WARNING_MONTHS[outcome];
  if (!months) return null;
  const [y, m, d] = decidedOn.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return target.toISOString().slice(0, 10);
}

/** A warning counts until its expiry date, unless an appeal overturned it. */
export function isLiveWarning(
  input: { outcome: CaseOutcome | null; warningExpiresOn: string | null; appealResult: AppealResult | null; stage: CaseStage },
  today: string,
): boolean {
  if (!isWarning(input.outcome) || !input.warningExpiresOn) return false;
  if (input.appealResult === "OVERTURNED" || input.stage === "WITHDRAWN") return false;
  return today < input.warningExpiresOn;
}

/** Stages HR can move a case to from where it is (outcomes and appeals have their own forms). */
export function nextStages(stage: CaseStage): CaseStage[] {
  switch (stage) {
    case "REPORTED":
      return ["INVESTIGATION", "HEARING", "WITHDRAWN"];
    case "INVESTIGATION":
      return ["HEARING", "WITHDRAWN"];
    case "HEARING":
      return ["INVESTIGATION", "WITHDRAWN"];
    case "OUTCOME":
      return ["CLOSED"];
    default:
      return [];
  }
}

export function isOpen(stage: CaseStage): boolean {
  return stage !== "CLOSED" && stage !== "WITHDRAWN";
}

export function canRecordOutcome(stage: CaseStage): boolean {
  return stage === "REPORTED" || stage === "INVESTIGATION" || stage === "HEARING";
}

/** The employee may appeal within the window after an outcome (not a grievance they won). */
export function canAppeal(
  input: { stage: CaseStage; outcome: CaseOutcome | null; outcomeAt: string | null },
  today: string,
): boolean {
  if (input.stage !== "OUTCOME" || !input.outcome || !input.outcomeAt) return false;
  if (input.outcome === "NO_ACTION" || input.outcome === "UPHELD") return false;
  const last = new Date(`${input.outcomeAt.slice(0, 10)}T00:00:00.000Z`);
  last.setUTCDate(last.getUTCDate() + APPEAL_WINDOW_DAYS);
  return today <= last.toISOString().slice(0, 10);
}

export function formatCaseNumber(sequence: number): string {
  return `CASE-${String(sequence).padStart(5, "0")}`;
}

export function nextCaseSequence(existing: string[]): number {
  let max = 0;
  for (const number of existing) {
    const match = /^CASE-(\d+)$/.exec(number);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max + 1;
}

/**
 * How a viewer relates to a case:
 * - "manager": holds cases.manage and is not a party to it;
 * - "employee": the person the case is about, or who raised the grievance —
 *   sees it once they are told (always for their own grievance);
 * - null: no access (respondents never see a grievance about them).
 */
export function caseRole(
  item: { type: CaseType; employeeId: string; respondentEmployeeId: string | null; employeeNotifiedAt: string | null },
  viewer: { employeeId: string | null; canManage: boolean },
): "manager" | "employee" | null {
  const isParty = Boolean(viewer.employeeId && (viewer.employeeId === item.employeeId || viewer.employeeId === item.respondentEmployeeId));
  if (viewer.canManage && !isParty) return "manager";
  if (viewer.employeeId && viewer.employeeId === item.employeeId) {
    if (item.type === "GRIEVANCE" || item.employeeNotifiedAt) return "employee";
  }
  return null;
}

/**
 * Who may delete a case made in error: the HR handler side, or an HR officer
 * (cases.manage) deleting a case they raised themselves, e.g. their own
 * grievance filed by mistake or for testing. An employee without case access
 * can never delete one.
 */
export function canDeleteCase(
  role: "manager" | "employee",
  viewer: { userId: string; canManage: boolean },
  raisedByUserId: string | null,
): boolean {
  if (role === "manager") return true;
  return viewer.canManage && Boolean(raisedByUserId) && raisedByUserId === viewer.userId;
}

export type NewCaseInput = {
  type: string;
  employeeId: string;
  category: string;
  severity: string;
  summary: string;
  details: string;
  incidentDate: string;
  today: string;
};

export function validateNewCase(input: NewCaseInput): string[] {
  const problems: string[] = [];
  if (input.type !== "DISCIPLINARY" && input.type !== "GRIEVANCE") return ["Choose disciplinary or grievance."];
  const type = input.type as CaseType;
  if (!input.employeeId) problems.push(type === "DISCIPLINARY" ? "Choose the employee." : "Choose who raised it.");
  if (!CATEGORIES_BY_TYPE[type].includes(input.category)) problems.push("Choose a category.");
  if (type === "DISCIPLINARY" && !(input.severity in SEVERITY_LABEL)) problems.push("Choose how serious it is.");
  if (input.summary.trim().length < 3) problems.push("Give it a short summary.");
  if (input.summary.length > 160) problems.push("Keep the summary under 160 characters.");
  if (input.details.trim().length < 10) problems.push("Describe what happened (at least a sentence).");
  if (input.incidentDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.incidentDate)) problems.push("Enter a valid date.");
    else if (input.incidentDate > input.today) problems.push("The date can't be in the future.");
  }
  return problems;
}

/** Why a closed case's details can't be changed (cases can't be reopened). */
export const CLOSED_CASE_EDIT_REASON =
  "This case is closed and closed cases can't be reopened, so its details stay as they were. Add a note to the timeline to record a correction.";

/** HR may correct the case details (summary, category, …) while the case is open. */
export function canEditCaseDetails(stage: CaseStage): boolean {
  return isOpen(stage);
}

/**
 * The person a case is about (or who raised the grievance) can be changed only
 * before an outcome, before a disciplinary employee has been told, and when
 * the case did not come from that person's own help request.
 */
export function canChangeCasePerson(input: {
  type: CaseType;
  stage: CaseStage;
  employeeNotifiedAt: string | null;
  sourceTicketId: string | null;
}): boolean {
  if (!canRecordOutcome(input.stage) || input.sourceTicketId) return false;
  return input.type === "GRIEVANCE" || !input.employeeNotifiedAt;
}

/** Entries people write themselves; stage, outcome and appeal lines mirror the case and are not edited. */
export const EDITABLE_ENTRY_KINDS: CaseEntryKind[] = ["NOTE", "MEETING", "DOCUMENT", "EMPLOYEE"];

/**
 * Who may correct a timeline entry's text: its author, or an HR case manager
 * for HR entries (never the employee's own words). The employee can correct
 * their own messages only while the case is open.
 */
export function canEditCaseEntry(
  entry: { kind: CaseEntryKind; authorUserId: string | null },
  viewer: { userId: string; role: "manager" | "employee" },
  stage: CaseStage,
): boolean {
  if (!EDITABLE_ENTRY_KINDS.includes(entry.kind)) return false;
  const isAuthor = Boolean(entry.authorUserId) && entry.authorUserId === viewer.userId;
  if (viewer.role === "employee") return isAuthor && entry.kind === "EMPLOYEE" && isOpen(stage);
  return isAuthor || entry.kind !== "EMPLOYEE";
}

export type CaseDetailsInput = {
  category: string;
  severity: string;
  summary: string;
  details: string;
  incidentDate: string;
  today: string;
};

/** Checks for an edit of an existing case (the type stays as opened). */
export function validateCaseDetails(type: CaseType, input: CaseDetailsInput): string[] {
  return validateNewCase({ ...input, type, employeeId: "kept" });
}
