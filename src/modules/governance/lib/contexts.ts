import type { ContextType } from "./model";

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
  { code: "appraisal", name: "Performance appraisals", parentCode: "administrative", description: "" },
  { code: "assets", name: "Asset authorisation", parentCode: "administrative", description: "" },
  { code: "procurement", name: "Procurement", parentCode: "administrative", description: "" },
  { code: "inventory.request", name: "Stock requests", parentCode: "administrative", description: "Asking for items from stock (toner, stationery, parts). Without a workflow, whoever issues stock decides." },
  { code: "finance", name: "Financial authorisation", parentCode: "administrative", description: "" },
  { code: "conflict_of_interest", name: "Conflict of interest", parentCode: null, description: "The named officer may never act on this person's requests." },
];

/** Facts a condition may use, with the label and type the Studio shows. */
export const CONDITION_FIELDS: readonly { field: string; label: string; type: "number" | "text" | "yesno"; options?: { value: string; label: string }[] }[] = [
  { field: "days", label: "Working days requested", type: "number" },
  { field: "amount", label: "Amount", type: "number" },
  { field: "leaveCategory", label: "Leave category", type: "text", options: [{ value: "VACATION", label: "Vacation" }, { value: "SICK", label: "Sick" }, { value: "PERSONAL", label: "Personal" }, { value: "OTHER", label: "Other" }] },
  { field: "employmentType", label: "Employment type", type: "text" },
  { field: "managementLevel", label: "Management level", type: "number" },
  { field: "hasDocument", label: "Supporting document provided", type: "yesno" },
  { field: "isPaid", label: "Paid leave", type: "yesno" },
  { field: "overlapping", label: "Colleagues away at the same time", type: "number" },
  { field: "belowMinimumStaffing", label: "Department below its minimum", type: "yesno" },
  { field: "subjectIsOfficer", label: "The employee signs for others", type: "yesno" },
  { field: "noticeDays", label: "Days of notice given", type: "number" },
  { field: "payPercent", label: "Lowest pay % decided (sick leave)", type: "number" },
  { field: "isException", label: "Outside the sick leave policy", type: "yesno" },
];

/** What a try-out assumes until told otherwise. */
export const USUAL_FACTS: Readonly<Record<string, string | number | boolean | null>> = { hasDocument: false, isPaid: true, overlapping: 0, belowMinimumStaffing: false, noticeDays: 14 };

export function leaveRequestType(category: string | null | undefined): string {
  return `leave.${(category ?? "OTHER").toLowerCase()}`;
}
