import type { ContextType, OrgSnapshot } from "./model";

/** Built-in relationship and request types. Organisations can add their own. */
export const DEFAULT_CONTEXTS: readonly (ContextType & { description: string })[] = [
  { code: "administrative", name: "Administrative reporting", parentCode: null, description: "The everyday manager." },
  { code: "secondary", name: "Secondary supervisor", parentCode: null, description: "A second person the employee answers to." },
  { code: "technical", name: "Technical reporting", parentCode: null, description: "Who guides the technical work." },
  { code: "functional", name: "Functional supervision", parentCode: null, description: "Who supervises a function across departments." },
  { code: "project", name: "Project reporting", parentCode: null, description: "Who the employee answers to on a project." },
  { code: "leave", name: "All leave", parentCode: "administrative", description: "Used by every leave type without its own officer." },
  { code: "leave.vacation", name: "Vacation leave", parentCode: "leave", description: "" },
  { code: "leave.sick", name: "Sick leave", parentCode: "leave", description: "" },
  { code: "leave.sick.classify", name: "Sick leave decisions", parentCode: "leave.sick", description: "Deciding the pay of sick days past the ordinary balance, within the sick leave policy." },
  { code: "leave.sick.exception", name: "Sick leave exceptions", parentCode: "leave.sick", description: "A pay decision on extended sick days outside the sick leave policy. Needs a workflow." },
  { code: "leave.personal", name: "Personal leave", parentCode: "leave", description: "" },
  { code: "leave.other", name: "Other leave", parentCode: "leave", description: "" },
  { code: "leave.notice", name: "Absence notices", parentCode: "leave", description: "Telling the office about an absence, before any leave is applied for." },
  { code: "leave.change", name: "Leave changes and extensions", parentCode: "leave", description: "Changing the dates of approved leave." },
  { code: "leave.cancellation", name: "Cancelling approved leave", parentCode: "leave", description: "" },
  { code: "leave.return", name: "Return to duty", parentCode: "leave", description: "" },
  { code: "overtime", name: "Overtime", parentCode: "administrative", description: "" },
  { code: "appraisal", name: "Performance appraisals", parentCode: "administrative", description: "Used by every kind of appraisal without its own." },
  { code: "appraisal.annual", name: "Annual appraisals", parentCode: "appraisal", description: "" },
  { code: "appraisal.probation", name: "Probation appraisals", parentCode: "appraisal", description: "" },
  { code: "appraisal.contract", name: "Contract appraisals", parentCode: "appraisal", description: "" },
  { code: "appraisal.follow_up", name: "Follow-up appraisals", parentCode: "appraisal", description: "" },
  { code: "appraisal.appeal", name: "Appraisal appeals", parentCode: "appraisal", description: "An employee's formal appeal against a finished appraisal. Needs a workflow of its own." },
  { code: "assets", name: "Asset authorisation", parentCode: "administrative", description: "" },
  { code: "procurement", name: "Procurement", parentCode: "administrative", description: "" },
  { code: "inventory.request", name: "Stock requests", parentCode: "administrative", description: "Asking for items from stock (toner, stationery, parts). Without a workflow, whoever issues stock decides." },
  { code: "expense.claim", name: "Expense claims", parentCode: "administrative", description: "Money an employee spent and asks to have back." },
  { code: "registry.requisition", name: "Requisitions", parentCode: "administrative", description: "Asking for something to be bought." },
  { code: "finance", name: "Financial authorisation", parentCode: "administrative", description: "" },
  { code: "conflict_of_interest", name: "Conflict of interest", parentCode: null, description: "The named officer may never act on this person's requests." },
];

/** Facts a condition may use, with the label and type the Studio shows. */
export type ConditionField = {
  field: string; label: string; type: "number" | "text" | "yesno";
  options?: { value: string; label: string }[];
  /** Counted over a period the condition names. */
  period?: boolean;
};
export const CONDITION_FIELDS: readonly ConditionField[] = [
  { field: "days", label: "Working days requested", type: "number" },
  { field: "amount", label: "Amount", type: "number" },
  { field: "leaveType", label: "Leave type", type: "text", options: [] },
  { field: "leaveCategory", label: "Leave category", type: "text", options: [{ value: "VACATION", label: "Vacation" }, { value: "SICK", label: "Sick" }, { value: "PERSONAL", label: "Personal" }, { value: "OTHER", label: "Other" }] },
  { field: "consecutiveDays", label: "Working days away in a row, with leave joined to it", type: "number" },
  { field: "takenDays", label: "Days of this leave type, with this request", type: "number", period: true },
  { field: "availableBalance", label: "Leave balance before this request", type: "number" },
  { field: "balanceAfter", label: "Leave balance after this request", type: "number" },
  { field: "employmentType", label: "Employment type", type: "text" },
  { field: "department", label: "Department", type: "text", options: [] },
  { field: "position", label: "Position", type: "text", options: [] },
  { field: "managementLevel", label: "Management level", type: "number" },
  { field: "hasDocument", label: "Supporting document provided", type: "yesno" },
  { field: "documentNeeded", label: "The leave rules ask for a document", type: "yesno" },
  { field: "isPaid", label: "Paid leave", type: "yesno" },
  { field: "workInjury", label: "Sick leave reported as a possible work injury", type: "yesno" },
  { field: "overlapping", label: "Colleagues away at the same time", type: "number" },
  { field: "belowMinimumStaffing", label: "Department below its minimum", type: "yesno" },
  { field: "officerAvailable", label: "The usual officer can sign that day", type: "yesno" },
  { field: "subjectIsOfficer", label: "The employee signs for others", type: "yesno" },
  { field: "noticeDays", label: "Days of notice given", type: "number" },
  { field: "payPercent", label: "Lowest pay % decided (sick leave)", type: "number" },
  { field: "appraisalKind", label: "Kind of appraisal", type: "text", options: [{ value: "ANNUAL", label: "Annual" }, { value: "PROBATION", label: "Probation" }, { value: "CONTRACT", label: "Contract" }, { value: "FOLLOW_UP", label: "Follow-up" }] },
  { field: "disagreed", label: "The employee disagrees with the appraisal", type: "yesno" },
  { field: "overallRating", label: "Overall appraisal rating", type: "number" },
  { field: "ratingGap", label: "Biggest gap between the two ratings", type: "number" },
  { field: "isException", label: "Outside the sick leave policy", type: "yesno" },
];

/** What a try-out assumes until told otherwise. */
export const USUAL_FACTS: Readonly<Record<string, string | number | boolean | null>> = { hasDocument: false, isPaid: true, workInjury: false, overlapping: 0, belowMinimumStaffing: false, noticeDays: 14, disagreed: false };

const LEAVE_TYPE = "leave.type.";
/** One leave type has its own code under its category, so a type without its own rule follows the category. */
export const leaveTypeCode = (leaveTypeId: string) => `${LEAVE_TYPE}${leaveTypeId}`;
export const leaveTypeIdOf = (code: string) => (code.startsWith(LEAVE_TYPE) ? code.slice(LEAVE_TYPE.length) : null);

export function leaveRequestType(category: string | null | undefined, leaveTypeId?: string | null): string {
  return leaveTypeId ? leaveTypeCode(leaveTypeId) : `leave.${(category ?? "OTHER").toLowerCase()}`;
}

/** Leave types as kinds of request. A type named like its category says which one it is. */
export function leaveTypeContexts(types: readonly { id: string; name: string; category: string | null; isActive: boolean }[]): ContextType[] {
  const taken = new Set(DEFAULT_CONTEXTS.map((c) => c.name.toLowerCase()));
  return types.map((t) => ({ code: leaveTypeCode(t.id), name: taken.has(t.name.trim().toLowerCase()) ? `${t.name} (this type only)` : t.name, parentCode: leaveRequestType(t.category), leaveType: { id: t.id, isActive: t.isActive } }));
}

/** The four leave categories, and any leave type with a rule of its own (or all of them, where a workflow asks about the type). */
export function leaveKinds(org: Pick<OrgSnapshot, "contexts" | "rules">, askedAbout = false): string[] {
  const named = new Set(org.rules.filter((r) => !r.endedAt).map((r) => r.contextCode));
  return [...LEAVE_CATEGORY_CODES, ...[...org.contexts.values()].filter((c) => c.leaveType && (named.has(c.code) || (askedAbout && c.leaveType.isActive))).map((c) => c.code)];
}
/** Kinds of appraisal that follow "Performance appraisals" unless they have their own. An appeal never does. */
export const APPRAISAL_KIND_CODES = ["appraisal", "appraisal.annual", "appraisal.probation", "appraisal.contract", "appraisal.follow_up"] as const;
/** The kinds in use: the general one, and any with a rule of its own. None while no appraisal has a workflow. */
export function appraisalKinds(org: Pick<OrgSnapshot, "rules">): string[] {
  const named = new Set(org.rules.filter((r) => !r.endedAt && r.kind === "WORKFLOW").map((r) => r.contextCode));
  const own = APPRAISAL_KIND_CODES.filter((c) => named.has(c));
  return own.length ? [...new Set(["appraisal", ...own])] : [];
}
/** Requests outside leave and appraisals that run on a policy. */
export const OTHER_KIND_CODES = ["expense.claim", "registry.requisition", "inventory.request"] as const;
/** Those with a policy of their own. */
export function otherKinds(org: Pick<OrgSnapshot, "rules">): string[] {
  const named = new Set(org.rules.filter((r) => !r.endedAt && r.kind === "WORKFLOW").map((r) => r.contextCode));
  return OTHER_KIND_CODES.filter((c) => named.has(c));
}
export const LEAVE_CATEGORY_CODES = ["leave.vacation", "leave.sick", "leave.personal", "leave.other"] as const;

/** The facts with this organisation's own leave types, departments and positions to choose from. */
export function fieldsFor(org: Pick<OrgSnapshot, "contexts" | "departments" | "positions" | "employees">): ConditionField[] {
  const sorted = (list: { value: string; label: string }[]) => list.sort((a, b) => a.label.localeCompare(b.label));
  const own: Record<string, () => { value: string; label: string }[]> = {
    leaveType: () => sorted([...org.contexts.values()].flatMap((c) => (c.leaveType ? [{ value: c.leaveType.id, label: c.leaveType.isActive ? c.name : `${c.name} (not in use)` }] : []))),
    department: () => sorted([...org.departments.values()].map((d) => ({ value: d.id, label: d.name }))),
    position: () => sorted([...org.positions.values()].map((p) => ({ value: p.id, label: `${p.title}${p.code ? ` · ${p.code}` : ""}` }))),
    employmentType: () => sorted([...new Set([...org.employees.values()].flatMap((e) => e.employmentType ?? []))].map((v) => ({ value: v, label: v.charAt(0) + v.slice(1).toLowerCase().replaceAll("_", " ") }))),
  };
  return CONDITION_FIELDS.map((f) => { const options = own[f.field]?.(); return options ? { ...f, options } : f; });
}
