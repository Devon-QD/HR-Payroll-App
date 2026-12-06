/**
 * Standard (system) employment fields. These bind to canonical, strongly
 * typed columns that core logic depends on (dates, salary, gratuity inputs,
 * leave). Configuration may relabel, place, hide or require them within the
 * limits below; it can never remove a protected dependency, and no custom
 * field ever feeds a calculation.
 */
import type { EmploymentFieldType } from "./field-types";

export type RecordKind = "CONTRACT" | "CONCURRENT";
export type AccessLevel = "ALL" | "REMUNERATION" | "HR_ONLY";
export type Surface = "capture" | "register" | "quickFacts" | "overview";

export type StandardFieldKind =
  /** A stored canonical value shown as label/value. */
  | "value"
  /** Calculated from stored values by an existing mechanism (read only). */
  | "derived"
  /** A whole existing component (allowance table, gratuity panel, ...). */
  | "widget";

export type StandardField = {
  key: string;
  label: string;
  description: string;
  kind: StandardFieldKind;
  /** How the value is formatted; widgets have none. */
  valueType?: EmploymentFieldType;
  recordKinds: readonly RecordKind[];
  access: AccessLevel;
  /** Capture can never drop below this (backend requires the column). */
  lockedCapture?: "REQUIRED";
  /** The contract-form input this field controls, when capture is configurable. */
  formInput?: string;
  /** Not offered as a register column (widgets, long text). */
  noRegister?: boolean;
  /** Not offered in Quick Facts. */
  noQuickFacts?: boolean;
  /** Width this field takes in an overview row by default (of 4). */
  defaultSpan?: 1 | 2 | 3 | 4;
  /** Text for an empty value when the display mode does not hide it. */
  emptyText?: string;
};

const BOTH: readonly RecordKind[] = ["CONTRACT", "CONCURRENT"];
const CONTRACT: readonly RecordKind[] = ["CONTRACT"];
const CONCURRENT: readonly RecordKind[] = ["CONCURRENT"];

export const STANDARD_FIELDS: readonly StandardField[] = [
  // Identity and particulars
  { key: "employee_card", label: "Employee", description: "Name, number and photo card (Quick Facts).", kind: "derived", recordKinds: BOTH, access: "ALL", noRegister: true },
  { key: "employee_name", label: "Employee", description: "Employee or officer name.", kind: "derived", valueType: "TEXT", recordKinds: BOTH, access: "ALL" },
  { key: "internal_reference", label: "Internal reference", description: "Immutable system reference for the employment record (ER-…). Never printed on signed documents.", kind: "value", valueType: "TEXT", recordKinds: BOTH, access: "ALL" },
  { key: "official_contract_number", label: "Contract number", description: "Official contract number, when the organisation uses one (see Identification & numbering).", kind: "value", valueType: "TEXT", recordKinds: CONTRACT, access: "ALL", formInput: "contractNumber" },
  { key: "employment_model", label: "Employment type", description: "The record's employment model.", kind: "value", valueType: "TEXT", recordKinds: BOTH, access: "ALL" },
  { key: "employment_status", label: "Status", description: "Workflow status of the record.", kind: "value", valueType: "TEXT", recordKinds: BOTH, access: "ALL" },
  { key: "contract_action", label: "Contract action", description: "Initial contract, renewal, amendment, ...", kind: "value", valueType: "TEXT", recordKinds: CONTRACT, access: "ALL" },
  { key: "job_title", label: "Job title", description: "Title on the contract or office held.", kind: "value", valueType: "TEXT", recordKinds: CONTRACT, access: "ALL", lockedCapture: "REQUIRED" },
  { key: "position", label: "Position", description: "Position (for an acting record: the acting position).", kind: "value", valueType: "POSITION_REF", recordKinds: BOTH, access: "ALL" },
  { key: "department", label: "Department", description: "Department or division.", kind: "value", valueType: "DEPARTMENT_REF", recordKinds: BOTH, access: "ALL" },
  { key: "substantive_position", label: "Substantive position", description: "The position held on the substantive record an acting appointment sits beside.", kind: "derived", valueType: "TEXT", recordKinds: CONCURRENT, access: "ALL" },
  { key: "start_date", label: "Commencement", description: "Start of the contract or appointment.", kind: "value", valueType: "DATE", recordKinds: BOTH, access: "ALL", lockedCapture: "REQUIRED" },
  { key: "end_date", label: "Expiration", description: "End of the contract or appointment. Never invented for open-ended arrangements.", kind: "value", valueType: "DATE", recordKinds: BOTH, access: "ALL", formInput: "endDate", emptyText: "No end date" },
  { key: "contract_duration", label: "Duration", description: "Calculated from commencement and expiration.", kind: "derived", valueType: "TEXT", recordKinds: BOTH, access: "ALL" },
  { key: "remaining_period", label: "Remaining", description: "Calculated time left before expiration.", kind: "derived", valueType: "TEXT", recordKinds: BOTH, access: "ALL" },
  { key: "next_milestone", label: "Next milestone", description: "Nearest employment milestone (expiration, probation, increment, ...).", kind: "derived", valueType: "TEXT", recordKinds: BOTH, access: "ALL" },
  { key: "renewal_status", label: "Renewal", description: "Whether a renewal or extension follows this contract.", kind: "derived", valueType: "TEXT", recordKinds: CONTRACT, access: "ALL" },
  { key: "probation_end_date", label: "Probation end", description: "End of the probation period. Reaching it does not confirm the appointment.", kind: "value", valueType: "DATE", recordKinds: CONTRACT, access: "ALL", formInput: "probationEndDate", emptyText: "None" },
  { key: "notice_period", label: "Notice period", description: "Notice period in days.", kind: "value", valueType: "INTEGER", recordKinds: CONTRACT, access: "ALL", formInput: "noticePeriodDays" },
  { key: "fte", label: "FTE", description: "Full-time equivalent.", kind: "value", valueType: "DECIMAL", recordKinds: CONTRACT, access: "ALL", formInput: "fte" },
  { key: "standard_hours", label: "Hours per week", description: "Standard hours per week.", kind: "value", valueType: "DECIMAL", recordKinds: CONTRACT, access: "ALL", formInput: "standardHoursPerWeek" },
  { key: "signed_date", label: "Signed", description: "Date the contract was signed.", kind: "value", valueType: "DATE", recordKinds: CONTRACT, access: "ALL", formInput: "signedDate", emptyText: "Not recorded" },
  { key: "collection_status", label: "Collected", description: "Whether the employee collected the contract.", kind: "derived", valueType: "TEXT", recordKinds: CONTRACT, access: "ALL" },
  { key: "document_reference", label: "Document reference", description: "Reference of the filed contract document.", kind: "value", valueType: "TEXT", recordKinds: CONTRACT, access: "ALL", formInput: "documentReference" },
  { key: "notes", label: "Notes", description: "Free-text notes.", kind: "value", valueType: "LONG_TEXT", recordKinds: BOTH, access: "HR_ONLY", formInput: "notes", noRegister: true, noQuickFacts: true, defaultSpan: 4 },
  // Remuneration (payroll inputs: protected)
  { key: "base_salary", label: "Base salary", description: "Payroll salary input. Only this field pays salary; no custom field ever does.", kind: "value", valueType: "CURRENCY", recordKinds: CONTRACT, access: "REMUNERATION", lockedCapture: "REQUIRED" },
  { key: "allowances_monthly", label: "Allowances / mth", description: "Recurring allowances per month (existing calculation).", kind: "derived", valueType: "CURRENCY", recordKinds: CONTRACT, access: "REMUNERATION" },
  { key: "total_remuneration", label: "Monthly gross", description: "Base salary plus recurring allowances (existing calculation).", kind: "derived", valueType: "CURRENCY", recordKinds: CONTRACT, access: "REMUNERATION" },
  { key: "annual_remuneration", label: "Annual gross", description: "Annual gross (existing calculation).", kind: "derived", valueType: "CURRENCY", recordKinds: CONTRACT, access: "REMUNERATION" },
  { key: "net_gratuity", label: "Net gratuity", description: "Estimated net gratuity (existing gratuity calculation).", kind: "derived", valueType: "CURRENCY", recordKinds: CONTRACT, access: "REMUNERATION" },
  { key: "gratuity_eligible", label: "Gratuity applies", description: "Gratuity eligibility on the contract (gratuity input).", kind: "value", valueType: "BOOLEAN", recordKinds: CONTRACT, access: "ALL", formInput: "gratuityEligible" },
  { key: "remuneration_basis", label: "Remuneration basis", description: "How the acting appointment is remunerated.", kind: "value", valueType: "LONG_TEXT", recordKinds: CONCURRENT, access: "REMUNERATION", defaultSpan: 2 },
  { key: "acting_allowance", label: "Acting allowance", description: "Recorded amount. Not paid by payroll from this record: add a recurring pay item.", kind: "value", valueType: "CURRENCY", recordKinds: CONCURRENT, access: "REMUNERATION" },
  // Existing components (overview only)
  { key: "period_timeline", label: "Employment timeline", description: "Commencement-to-expiration bar; a milestone list for open-ended records.", kind: "widget", recordKinds: BOTH, access: "ALL", noRegister: true, noQuickFacts: true, defaultSpan: 4 },
  { key: "allowances", label: "Allowances", description: "Allowance table with amendment controls.", kind: "widget", recordKinds: CONTRACT, access: "REMUNERATION", noRegister: true, noQuickFacts: true, defaultSpan: 4 },
  { key: "gratuity", label: "Gratuity", description: "Gratuity estimate and settlement (existing calculation and actions).", kind: "widget", recordKinds: CONTRACT, access: "REMUNERATION", noRegister: true, noQuickFacts: true, defaultSpan: 4 },
  { key: "leave_entitlement", label: "Leave entitlement", description: "Entitlement table in the presentation that matches the leave policy.", kind: "widget", recordKinds: CONTRACT, access: "ALL", noRegister: true, noQuickFacts: true, defaultSpan: 4 },
  { key: "milestones", label: "Milestones", description: "All employment milestones with their status.", kind: "widget", recordKinds: BOTH, access: "ALL", noRegister: true, noQuickFacts: true, defaultSpan: 4 },
];

export const STANDARD_FIELD_BY_KEY: ReadonlyMap<string, StandardField> = new Map(
  STANDARD_FIELDS.map((field) => [field.key, field]),
);

export function isStandardFieldKey(key: string): boolean {
  return STANDARD_FIELD_BY_KEY.has(key);
}

export function standardFieldsFor(kind: RecordKind): StandardField[] {
  return STANDARD_FIELDS.filter((field) => field.recordKinds.includes(kind));
}

/** Whether a field may appear on a given surface at all. */
export function standardSurfaceAllowed(field: StandardField, surface: Surface): boolean {
  switch (surface) {
    case "capture":
      return field.kind === "value" && (Boolean(field.formInput) || Boolean(field.lockedCapture) || field.recordKinds.includes("CONCURRENT"));
    case "register":
      return !field.noRegister && field.kind !== "widget";
    case "quickFacts":
      return !field.noQuickFacts && field.kind !== "widget";
    case "overview":
      return true;
  }
}

/** Overview section catalogue. Labels are defaults; layouts may rename. */
export const SECTION_CATALOGUE = [
  { key: "employment", label: "Employment particulars" },
  { key: "appointment", label: "Appointment particulars" },
  { key: "contract", label: "Contract particulars" },
  { key: "acting", label: "Acting appointment" },
  { key: "remuneration", label: "Remuneration" },
  { key: "salary_progression", label: "Salary progression" },
  { key: "allowances", label: "Allowances" },
  { key: "benefits", label: "Employment benefits" },
  { key: "leave", label: "Leave entitlement" },
  { key: "gratuity", label: "Gratuity" },
  { key: "admin_refs", label: "Administrative references" },
  { key: "approvals", label: "Approval information" },
  { key: "milestones", label: "Milestones" },
  { key: "additional", label: "Additional information" },
] as const;

export type SectionKey = (typeof SECTION_CATALOGUE)[number]["key"];

export const SECTION_LABELS: Record<string, string> = Object.fromEntries(
  SECTION_CATALOGUE.map((section) => [section.key, section.label]),
);

export function isSectionKey(value: string): value is SectionKey {
  return value in SECTION_LABELS;
}

/** Quick Facts group catalogue. */
export const QUICK_FACT_GROUPS = [
  { key: "facts", label: "Quick facts" },
  { key: "person", label: "Employee" },
  { key: "pay", label: "Pay" },
  { key: "salary_progression", label: "Salary progression" },
  { key: "paperwork", label: "Paperwork" },
  { key: "admin_refs", label: "Administrative references" },
  { key: "additional", label: "Additional information" },
] as const;

export const QUICK_FACT_GROUP_LABELS: Record<string, string> = Object.fromEntries(
  QUICK_FACT_GROUPS.map((group) => [group.key, group.label]),
);

/** Header chips the record band may show. */
export const HEADER_CHIPS = [
  { key: "status", label: "Status (Current / Expired / ...)" },
  { key: "classification", label: "Contract classification (Fixed Term, Temporary, ...)" },
  { key: "employment_model", label: "Employment type" },
  { key: "collection", label: "Document collection" },
  { key: "probation", label: "Probation" },
  { key: "milestone", label: "Next milestone" },
  { key: "reference", label: "Record reference" },
  { key: "amended_after_collection", label: "Amended after collection" },
] as const;

export type HeaderChipKey = (typeof HEADER_CHIPS)[number]["key"];

export const HEADER_CHIP_KEYS: ReadonlySet<string> = new Set(HEADER_CHIPS.map((chip) => chip.key));
