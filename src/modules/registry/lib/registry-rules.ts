/**
 * Administrative Registry: pure rules and vocabulary (client-safe).
 */

export const REGISTRY_SETTING_CODE = "registry.settings";

/** Optional parts of the Registry an organisation can switch off (R4). */
export const REGISTRY_CAPABILITIES = ["correspondence", "meetings", "actions", "requisitions", "reports"] as const;
export type RegistryCapability = (typeof REGISTRY_CAPABILITIES)[number];
export const REGISTRY_CAPABILITY_LABELS: Record<RegistryCapability, { label: string; hint: string }> = {
  correspondence: { label: "Correspondence register", hint: "Letters in and out, replies due and overdue." },
  meetings: { label: "Meetings, submissions and decisions", hint: "Board and committee meetings with the decisions taken." },
  actions: { label: "Action tracker", hint: "Follow-ups on references with owners, due dates and reminders." },
  requisitions: { label: "Requisitions", hint: "Requests with lines and an approval route." },
  reports: { label: "Reports", hint: "Figures for a period, with CSV download." },
};

/** What happens when an approved amount would be exceeded (R4c). */
export const CEILING_POLICIES = ["WARN", "BLOCK"] as const;
export type CeilingPolicy = (typeof CEILING_POLICIES)[number];
export const CEILING_POLICY_LABELS: Record<CeilingPolicy, string> = {
  WARN: "Warn, but allow it",
  BLOCK: "Refuse it",
};

export type RegistrySettings = {
  enabled: boolean;
  /** What the organisation calls the workspace ("Registry", "Note Register"…). */
  displayName: string;
  /** Capabilities switched off (everything else is on). */
  off: RegistryCapability[];
  /** Past an approved amount: warn (default) or refuse. */
  ceiling: CeilingPolicy;
};

export const DEFAULT_REGISTRY_SETTINGS: RegistrySettings = {
  enabled: false,
  displayName: "Registry",
  off: [],
  ceiling: "WARN",
};

export function parseRegistrySettings(value: unknown): RegistrySettings {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const name = typeof raw.displayName === "string" ? raw.displayName.trim().slice(0, 40) : "";
  const off = Array.isArray(raw.off) ? REGISTRY_CAPABILITIES.filter((key) => raw.off && (raw.off as unknown[]).includes(key)) : [];
  return {
    enabled: raw.enabled === true,
    displayName: name || DEFAULT_REGISTRY_SETTINGS.displayName,
    off,
    ceiling: raw.ceiling === "BLOCK" ? "BLOCK" : "WARN",
  };
}

export function capabilityOn(settings: { off?: readonly string[] }, capability: RegistryCapability): boolean {
  return !(settings.off ?? []).includes(capability);
}

export const TRACKING_MODES = ["NUMBERING_ONLY", "TRACKING", "WORKFLOW"] as const;
export type TrackingMode = (typeof TRACKING_MODES)[number];
export const TRACKING_MODE_LABELS: Record<TrackingMode, string> = {
  NUMBERING_ONLY: "Numbering only",
  TRACKING: "Administrative tracking",
  WORKFLOW: "Full workflow",
};
export const TRACKING_MODE_HINTS: Record<TrackingMode, string> = {
  NUMBERING_ONLY: "Issue the number and keep its subject and description. Nothing else is asked.",
  TRACKING: "Also record submission, decision and follow-up details when they happen.",
  WORKFLOW: "Administrative tracking now; routing through Sign-off arrives in a later phase.",
};
export function coerceTrackingMode(value: unknown): TrackingMode {
  return (TRACKING_MODES as readonly unknown[]).includes(value) ? (value as TrackingMode) : "NUMBERING_ONLY";
}

export const CONFIDENTIALITY_LEVELS = ["NORMAL", "CONFIDENTIAL", "RESTRICTED"] as const;
export type Confidentiality = (typeof CONFIDENTIALITY_LEVELS)[number];
export const CONFIDENTIALITY_LABELS: Record<Confidentiality, string> = {
  NORMAL: "Normal",
  CONFIDENTIAL: "Confidential",
  RESTRICTED: "Restricted",
};
export function coerceConfidentiality(value: unknown): Confidentiality {
  return (CONFIDENTIALITY_LEVELS as readonly unknown[]).includes(value) ? (value as Confidentiality) : "NORMAL";
}

/** Reference status (what happened to the number itself). */
/** A reference that was cancelled or voided: kept in the register, never changed again. */
export function isCancelledOrVoided(issuanceStatus: string): boolean {
  return issuanceStatus === "CANCELLED" || issuanceStatus === "VOIDED";
}

export const ISSUANCE_STATUSES = [
  "DRAFT",
  "RESERVED",
  "LAPSED",
  "ISSUED",
  "REGISTERED",
  "CANCELLED",
  "VOIDED",
  "SUPERSEDED",
  "IMPORTED",
] as const;
export type IssuanceStatus = (typeof ISSUANCE_STATUSES)[number];
export const ISSUANCE_STATUS_LABELS: Record<IssuanceStatus, string> = {
  DRAFT: "Draft",
  RESERVED: "Reserved",
  LAPSED: "Reservation not used",
  ISSUED: "Issued",
  REGISTERED: "Registered",
  CANCELLED: "Cancelled",
  VOIDED: "Voided",
  SUPERSEDED: "Superseded",
  IMPORTED: "Imported",
};
/** Statuses where the number is in force (shown without a warning tone). */
export const LIVE_ISSUANCE_STATUSES: readonly IssuanceStatus[] = ["ISSUED", "REGISTERED", "IMPORTED"];

export const REFERENCE_SOURCES = ["GENERATED", "MANUAL", "EXTERNAL", "HISTORICAL"] as const;
export type ReferenceSource = (typeof REFERENCE_SOURCES)[number];
export const REFERENCE_SOURCE_LABELS: Record<ReferenceSource, string> = {
  GENERATED: "Generated here",
  MANUAL: "Existing internal number",
  EXTERNAL: "Issued by an external authority",
  HISTORICAL: "Historical register",
};
export const REFERENCE_SOURCE_HINTS: Record<Exclude<ReferenceSource, "GENERATED">, string> = {
  MANUAL: "A number your organisation already issued outside this system (for example, on paper).",
  EXTERNAL: "An official number issued by another body. It is recorded under that authority, never as one you issued.",
  HISTORICAL: "An entry from an earlier register, recorded with its original date.",
};
export function coerceSource(value: unknown): ReferenceSource | null {
  return (REFERENCE_SOURCES as readonly unknown[]).includes(value) ? (value as ReferenceSource) : null;
}

export const ISSUER_MODES = ["INTERNAL", "EXTERNAL"] as const;
export type IssuerMode = (typeof ISSUER_MODES)[number];
export const ISSUER_MODE_LABELS: Record<IssuerMode, string> = {
  INTERNAL: "We issue these numbers",
  EXTERNAL: "Another authority issues these numbers",
};
export function coerceIssuerMode(value: unknown): IssuerMode {
  return value === "EXTERNAL" ? "EXTERNAL" : "INTERNAL";
}

/** Approval status: never implied by issuing a number. */
export const APPROVAL_STATUSES = [
  "NOT_REQUIRED",
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "AWAITING_APPROVAL",
  "APPROVED",
  "APPROVED_WITH_CONDITIONS",
  "DEFERRED",
  "REJECTED",
  "WITHDRAWN",
  "EXPIRED",
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];
export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  NOT_REQUIRED: "Not required",
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  AWAITING_APPROVAL: "Awaiting approval",
  APPROVED: "Approved",
  APPROVED_WITH_CONDITIONS: "Approved with conditions",
  DEFERRED: "Deferred",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
  EXPIRED: "Expired",
};
export function coerceApprovalStatus(value: unknown): ApprovalStatus | null {
  return (APPROVAL_STATUSES as readonly unknown[]).includes(value) ? (value as ApprovalStatus) : null;
}

export const IMPLEMENTATION_STATUSES = [
  "NOT_APPLICABLE",
  "NOT_STARTED",
  "IN_PROGRESS",
  "PARTIALLY_IMPLEMENTED",
  "COMPLETED",
  "ON_HOLD",
  "CANCELLED",
] as const;
export type ImplementationStatus = (typeof IMPLEMENTATION_STATUSES)[number];
export const IMPLEMENTATION_STATUS_LABELS: Record<ImplementationStatus, string> = {
  NOT_APPLICABLE: "Not applicable",
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  PARTIALLY_IMPLEMENTED: "Partially implemented",
  COMPLETED: "Completed",
  ON_HOLD: "On hold",
  CANCELLED: "Cancelled",
};
export function coerceImplementationStatus(value: unknown): ImplementationStatus | null {
  return (IMPLEMENTATION_STATUSES as readonly unknown[]).includes(value) ? (value as ImplementationStatus) : null;
}

export const AUTHORITY_KINDS = [
  "EXECUTIVE_COUNCIL",
  "CABINET",
  "MINISTRY",
  "DIVISION",
  "BOARD",
  "COMMITTEE",
  "REGULATOR",
  "PARENT",
  "SHAREHOLDER",
  "SUPPLIER",
  "INTERNAL",
  "OTHER",
] as const;
export type AuthorityKind = (typeof AUTHORITY_KINDS)[number];
export const AUTHORITY_KIND_LABELS: Record<AuthorityKind, string> = {
  EXECUTIVE_COUNCIL: "Executive Council",
  CABINET: "Cabinet",
  MINISTRY: "Government ministry",
  DIVISION: "Government division",
  BOARD: "Board of Directors",
  COMMITTEE: "Committee",
  REGULATOR: "Regulatory authority",
  PARENT: "Parent company",
  SHAREHOLDER: "Shareholder",
  SUPPLIER: "Supplier",
  INTERNAL: "Internal office",
  OTHER: "Other organisation",
};
export function coerceAuthorityKind(value: unknown): AuthorityKind {
  return (AUTHORITY_KINDS as readonly unknown[]).includes(value) ? (value as AuthorityKind) : "OTHER";
}

/** Permanent removal (number handed back) is only for fresh mistakes. */
export const PERMANENT_REMOVAL_WINDOW_HOURS = 24;
export const MAX_BATCH = 50;
export const MAX_RESERVATION_DAYS = 90;
export const MAX_TAGS = 12;

/** Tags: trimmed, de-duplicated (case-insensitive), at most MAX_TAGS of 40 chars. */
export function parseTags(raw: string | string[] | null | undefined): string[] {
  const list = Array.isArray(raw) ? raw : (raw ?? "").split(",");
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of list) {
    const tag = item.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

/**
 * Administrative (submission) status: separate from issuance. An issued
 * reference is not a submission; a submission is not an approval; an
 * internal clearance is not a decision of the external authority.
 */
export const ADMIN_STATUSES = [
  "ISSUED",
  "DRAFT_PREPARATION",
  "READY_FOR_SUBMISSION",
  "PENDING_INTERNAL_REVIEW",
  "RETURNED_FOR_CORRECTION",
  "INTERNALLY_CLEARED",
  "SUBMITTED",
  "AWAITING_DECISION",
  "DECISION_RECEIVED",
  "PENDING_VERIFICATION",
  "APPROVED",
  "APPROVED_WITH_CONDITIONS",
  "PARTIALLY_APPROVED",
  "REJECTED",
  "DEFERRED",
  "WITHDRAWN",
  "IMPLEMENTATION_PENDING",
  "PARTIALLY_IMPLEMENTED",
  "IMPLEMENTED",
  "CLOSED",
] as const;
export type AdminStatus = (typeof ADMIN_STATUSES)[number];

export const ADMIN_STATUS_LABELS: Record<AdminStatus, string> = {
  ISSUED: "Issued",
  DRAFT_PREPARATION: "Draft preparation",
  READY_FOR_SUBMISSION: "Ready for submission",
  PENDING_INTERNAL_REVIEW: "Pending internal review",
  RETURNED_FOR_CORRECTION: "Returned for correction",
  INTERNALLY_CLEARED: "Internally cleared",
  SUBMITTED: "Submitted",
  AWAITING_DECISION: "Awaiting decision",
  DECISION_RECEIVED: "Decision received",
  PENDING_VERIFICATION: "Pending verification",
  APPROVED: "Approved",
  APPROVED_WITH_CONDITIONS: "Approved with conditions",
  PARTIALLY_APPROVED: "Partially approved",
  REJECTED: "Rejected",
  DEFERRED: "Deferred",
  WITHDRAWN: "Withdrawn",
  IMPLEMENTATION_PENDING: "Implementation pending",
  PARTIALLY_IMPLEMENTED: "Partially implemented",
  IMPLEMENTED: "Implemented",
  CLOSED: "Closed",
};

/** Statuses offered for a tracking mode. Numbering-only stays "Issued". */
export function adminStatusesFor(mode: TrackingMode): readonly AdminStatus[] {
  return mode === "NUMBERING_ONLY" ? ["ISSUED", "CLOSED"] : ADMIN_STATUSES;
}

export function coerceAdminStatus(value: unknown): AdminStatus | null {
  return (ADMIN_STATUSES as readonly unknown[]).includes(value) ? (value as AdminStatus) : null;
}

export const DECISION_OUTCOMES = [
  "APPROVED",
  "APPROVED_WITH_CONDITIONS",
  "PARTIALLY_APPROVED",
  "REJECTED",
  "DEFERRED",
  "RETURNED_FOR_AMENDMENT",
  "WITHDRAWN",
  "SUPERSEDED",
  "REVOKED",
] as const;
export type DecisionOutcome = (typeof DECISION_OUTCOMES)[number];
export const DECISION_OUTCOME_LABELS: Record<DecisionOutcome, string> = {
  APPROVED: "Approved",
  APPROVED_WITH_CONDITIONS: "Approved with conditions",
  PARTIALLY_APPROVED: "Partially approved",
  REJECTED: "Rejected",
  DEFERRED: "Deferred",
  RETURNED_FOR_AMENDMENT: "Returned for amendment",
  WITHDRAWN: "Withdrawn",
  SUPERSEDED: "Superseded",
  REVOKED: "Revoked",
};

export function coerceOutcome(value: unknown): DecisionOutcome | null {
  return (DECISION_OUTCOMES as readonly unknown[]).includes(value) ? (value as DecisionOutcome) : null;
}

export const ACTIVITY_KIND_LABELS: Record<string, string> = {
  ISSUED: "Reference issued",
  IMPORTED: "Imported from earlier register",
  NOTE: "Update",
  AMENDED: "Amended",
  STATUS: "Status changed",
  CANCELLED: "Reference cancelled",
  VOIDED: "Reference voided",
  ARCHIVED: "Archived",
  RESTORED: "Restored from archive",
  REGISTERED: "Reference registered",
  RESERVED: "Reference reserved",
  RESERVATION_USED: "Reservation used",
  LAPSED: "Reservation released",
  SUPERSEDED: "Superseded",
  CORRECTED: "Reference corrected",
  DELETED: "Moved to the recycle bin",
  UNDELETED: "Restored from the recycle bin",
  LEGAL_HOLD: "Legal hold placed",
  LEGAL_HOLD_LIFTED: "Legal hold lifted",
  LINK_ADDED: "Linked",
  LINK_REMOVED: "Link removed",
  DETAILS_UPDATED: "Details updated",
  RESPONDED: "Reply recorded",
  ACTION_ADDED: "Action added",
  ACTION_UPDATED: "Action updated",
  ACTION_DONE: "Action completed",
  ACTION_CANCELLED: "Action cancelled",
  REQUISITION_SAVED: "Requisition updated",
  REQUISITION_SUBMITTED: "Submitted for approval",
  REQUISITION_APPROVED: "Approval step approved",
  REQUISITION_REJECTED: "Rejected",
  REQUISITION_RETURNED: "Returned for changes",
  REQUISITION_CANCELLED: "Requisition cancelled",
  REQUISITION_RECEIVED: "Delivery",
  EXPENDITURE_RECORDED: "Spending recorded",
  EXPENDITURE_REMOVED: "Spending entry removed",
  ATTACHMENT_ADDED: "Document attached",
  ATTACHMENT_REMOVED: "Document removed",
};

/**
 * Optional starting templates for reference types. Nothing is created until
 * an administrator picks one, and each can be renamed or switched off.
 */
export type ReferenceTypeTemplate = {
  code: string;
  name: string;
  description: string;
  trackingMode: TrackingMode;
  /** What details its records carry (R3); General when not given. */
  recordKind?: RecordKind;
};

export const REFERENCE_TYPE_TEMPLATES: readonly ReferenceTypeTemplate[] = [
  { code: "EC", name: "Executive Council Note", description: "Notes submitted to the Executive Council.", trackingMode: "TRACKING", recordKind: "SUBMISSION" },
  { code: "SEC", name: "Secretary's Note", description: "Notes submitted to the Secretary.", trackingMode: "TRACKING", recordKind: "SUBMISSION" },
  { code: "BN", name: "Board Note", description: "Notes submitted to the Board of Directors.", trackingMode: "TRACKING", recordKind: "SUBMISSION" },
  { code: "CN", name: "Cabinet Note", description: "Notes submitted to Cabinet.", trackingMode: "TRACKING", recordKind: "SUBMISSION" },
  { code: "MN", name: "Management Note", description: "Notes for management decision.", trackingMode: "TRACKING", recordKind: "SUBMISSION" },
  { code: "CP", name: "Committee Paper", description: "Papers for a committee.", trackingMode: "TRACKING", recordKind: "SUBMISSION" },
  { code: "PSS", name: "Permanent Secretary Submission", description: "Submissions to the Permanent Secretary.", trackingMode: "TRACKING", recordKind: "SUBMISSION" },
  { code: "MEMO", name: "Internal Memorandum", description: "Internal memoranda.", trackingMode: "NUMBERING_ONLY" },
  { code: "ADM", name: "Administrative Submission", description: "General administrative submissions.", trackingMode: "TRACKING", recordKind: "SUBMISSION" },
  { code: "COR", name: "Official Correspondence", description: "Outgoing official letters.", trackingMode: "NUMBERING_ONLY", recordKind: "CORRESPONDENCE" },
  { code: "IN", name: "Incoming Correspondence", description: "Letters and e-mails received, with replies tracked.", trackingMode: "NUMBERING_ONLY", recordKind: "CORRESPONDENCE" },
  { code: "BM", name: "Board Meeting", description: "Meetings of the Board of Directors.", trackingMode: "NUMBERING_ONLY", recordKind: "MEETING" },
  { code: "BD", name: "Board Decision", description: "Decisions of the Board, with their actions.", trackingMode: "TRACKING", recordKind: "DECISION" },
  { code: "RQ", name: "Requisition", description: "Requests to buy or obtain goods and services, approved step by step.", trackingMode: "TRACKING", recordKind: "REQUISITION" },
  { code: "EA", name: "Employment Authorisation", description: "Proposals to employ, appoint, renew or amend.", trackingMode: "TRACKING" },
  { code: "PA", name: "Procurement Approval", description: "Procurement approvals.", trackingMode: "TRACKING" },
  { code: "PP", name: "Project Proposal", description: "Project proposals.", trackingMode: "TRACKING" },
  { code: "ADN", name: "Asset Disposal Note", description: "Approvals to dispose of assets.", trackingMode: "TRACKING" },
  { code: "FA", name: "Financial Approval", description: "Financial approvals.", trackingMode: "TRACKING" },
];

export const DESTINATION_TEMPLATES: readonly { code: string; name: string }[] = [
  { code: "EXCO", name: "Executive Council" },
  { code: "SEC", name: "Secretary" },
  { code: "BOARD", name: "Board of Directors" },
  { code: "CAB", name: "Cabinet" },
  { code: "PS", name: "Permanent Secretary" },
  { code: "GM", name: "General Manager" },
  { code: "CEO", name: "Chief Executive Officer" },
  { code: "MGMT", name: "Management Committee" },
  { code: "FINCOM", name: "Finance Committee" },
  { code: "HRCOM", name: "Human Resources Committee" },
  { code: "PROCCOM", name: "Procurement Committee" },
  { code: "INTERNAL", name: "Internal Department" },
  { code: "EXTERNAL", name: "External Organisation" },
];

export const CATEGORY_TEMPLATES: readonly string[] = [
  "Employment",
  "Human Resources",
  "Recruitment",
  "Finance",
  "Payroll",
  "Procurement",
  "ICT",
  "Infrastructure",
  "Projects",
  "Asset Management",
  "Training",
  "Corporate Governance",
  "Legal",
  "Facilities",
  "Administration",
  "Policy",
  "General Correspondence",
  "Other",
];

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,19}$/;

/** Short codes: upper case letters, digits, _ and -, up to 20. */
export function normaliseCode(value: string): string | null {
  const code = value.trim().toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}

export const SUBJECT_MAX = 300;
export const DESCRIPTION_MAX = 8000;

export type GenerateInput = {
  referenceTypeId: string;
  subject: string;
  description: string;
  departmentId: string | null;
  destinationId: string | null;
  categoryId: string | null;
  responsibleOfficer: string | null;
  recordDate: string | null;
  confidentiality: Confidentiality;
  idempotencyKey: string;
  locationId?: string | null;
  businessUnitId?: string | null;
  /** For {PROJECT} numbering, e.g. an EdgeProjects code. */
  projectCode?: string | null;
  tags?: string[];
  /** Link the new reference to this record straight away (from a module card). */
  link?: { targetType: string; targetId: string } | null;
  /** Correspondence, meeting or decision details, saved with the record (R3). */
  details?: import("@/src/modules/registry/services/registry-governance").KindDetails | null;
};

export type FieldErrors = Partial<Record<keyof GenerateInput | keyof RegisterInput, string>>;

/** Registering a number that was not generated here. */
export type RegisterInput = GenerateInput & {
  source: Exclude<ReferenceSource, "GENERATED">;
  referenceNumber: string;
  issuingAuthorityId: string | null;
};

/** Validation shared by the quick form and the server action. */
export function validateGenerateInput(
  input: GenerateInput,
  options: { descriptionRequired: boolean },
): FieldErrors {
  const errors: FieldErrors = {};
  if (!input.referenceTypeId) errors.referenceTypeId = "Choose a reference type.";
  const subject = input.subject.trim();
  if (!subject) errors.subject = "Enter a subject.";
  else if (subject.length > SUBJECT_MAX) errors.subject = `Keep the subject under ${SUBJECT_MAX} characters.`;
  const description = input.description.trim();
  if (options.descriptionRequired && !description) {
    errors.description = "Describe what this reference is for.";
  } else if (description.length > DESCRIPTION_MAX) {
    errors.description = `Keep the description under ${DESCRIPTION_MAX} characters.`;
  }
  if (input.recordDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.recordDate)) {
    errors.recordDate = "Enter a valid date.";
  }
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(input.idempotencyKey)) {
    errors.idempotencyKey = "Something went wrong. Refresh the page and try again.";
  }
  if (input.projectCode != null && !/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(input.projectCode)) {
    errors.projectCode = "Enter a project code of up to 20 capital letters, digits or hyphens.";
  }
  return errors;
}

// ------------------------------------------------------------------- links

/** What a reference can be linked to. */
export const LINK_TARGET_TYPES = [
  "REGISTRY_RECORD",
  "EMPLOYEE",
  "CONTRACT",
  "DEPARTMENT",
  "ASSET",
  "PAY_RUN",
  "PAYROLL_RECURRING_ITEM",
] as const;
export type LinkTargetType = (typeof LINK_TARGET_TYPES)[number];
export const LINK_TARGET_LABELS: Record<LinkTargetType, string> = {
  REGISTRY_RECORD: "Another reference",
  EMPLOYEE: "Employee",
  CONTRACT: "Employment contract",
  DEPARTMENT: "Department",
  ASSET: "Asset",
  PAY_RUN: "Pay run",
  PAYROLL_RECURRING_ITEM: "Recurring pay item",
};
export function coerceLinkTarget(value: unknown): LinkTargetType | null {
  return (LINK_TARGET_TYPES as readonly unknown[]).includes(value) ? (value as LinkTargetType) : null;
}

export const LINK_RELATIONS = ["RELATES_TO", "AUTHORISES", "RESPONDS_TO", "IMPLEMENTS", "REFERS_TO"] as const;
export type LinkRelation = (typeof LINK_RELATIONS)[number];
export const LINK_RELATION_LABELS: Record<LinkRelation, string> = {
  RELATES_TO: "Relates to",
  AUTHORISES: "Authorises",
  RESPONDS_TO: "Responds to",
  IMPLEMENTS: "Implements",
  REFERS_TO: "Refers to",
};
/** How an incoming link reads from the other side. */
export const LINK_RELATION_INVERSE_LABELS: Record<LinkRelation, string> = {
  RELATES_TO: "Relates to",
  AUTHORISES: "Authorised by",
  RESPONDS_TO: "Answered by",
  IMPLEMENTS: "Implemented by",
  REFERS_TO: "Referred to by",
};
export function coerceLinkRelation(value: unknown): LinkRelation {
  return (LINK_RELATIONS as readonly unknown[]).includes(value) ? (value as LinkRelation) : "RELATES_TO";
}
/** Approval statuses that satisfy the payroll check. */
export const APPROVED_STATUSES = ["APPROVED", "APPROVED_WITH_CONDITIONS"] as const;

// ---------------------------------------------------------------------------
// R3: record kinds, correspondence, meetings, decisions and actions
// ---------------------------------------------------------------------------

function pick<T extends string>(list: readonly T[], value: unknown, fallback: T): T {
  return (list as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

export const RECORD_KINDS = ["GENERAL", "CORRESPONDENCE", "MEETING", "DECISION", "SUBMISSION", "REQUISITION"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export const RECORD_KIND_LABELS: Record<RecordKind, { label: string; hint: string }> = {
  GENERAL: { label: "General", hint: "A reference with its subject and description." },
  CORRESPONDENCE: { label: "Correspondence", hint: "Letters and e-mails in or out: who from or to, and when a reply is due." },
  MEETING: { label: "Meeting", hint: "A Board, committee or council meeting. Its decisions are listed on it." },
  DECISION: { label: "Decision", hint: "A decision taken at a meeting, with its outcome and the actions it gives rise to." },
  SUBMISSION: { label: "Submission", hint: "A paper put to a meeting for a decision." },
  REQUISITION: {
    label: "Requisition",
    hint: "A request to buy or obtain something: just a number for a paper form, or lines that go through the approval route in Settings → Approval routes.",
  },
};

export const REQUISITION_MODES = ["DIGITAL", "REFERENCE_ONLY"] as const;
export type RequisitionMode = (typeof REQUISITION_MODES)[number];
export const REQUISITION_MODE_LABELS: Record<RequisitionMode, { label: string; hint: string }> = {
  DIGITAL: { label: "With lines, approved here", hint: "List what is needed; it goes to each approver in turn." },
  REFERENCE_ONLY: { label: "Number only (paper form)", hint: "Just the reference number and total; the paper form is approved outside the app." },
};
export const coerceRequisitionMode = (value: unknown): RequisitionMode => pick(REQUISITION_MODES, value, "DIGITAL");

export const REQUISITION_STATUSES = ["DRAFT", "SUBMITTED", "APPROVED", "REJECTED", "RETURNED", "CANCELLED"] as const;
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number];
export const REQUISITION_STATUS_LABELS: Record<RequisitionStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Awaiting approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  RETURNED: "Returned for changes",
  CANCELLED: "Cancelled",
};
export const coerceRequisitionStatus = (value: unknown): RequisitionStatus => pick(REQUISITION_STATUSES, value, "DRAFT");
export const APPROVAL_STEP_STATUS_LABELS: Record<string, string> = {
  WAITING: "Waiting",
  PENDING: "With them now",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  RETURNED: "Returned",
  CANCELLED: "Not needed",
};
export const REQUISITION_MAX_LINES = 50;
export const coerceRecordKind = (value: unknown): RecordKind => pick(RECORD_KINDS, value, "GENERAL");

/** The capability a record kind belongs to (General belongs to none and is always on). */
export const KIND_CAPABILITY: Record<RecordKind, RegistryCapability | null> = {
  GENERAL: null,
  CORRESPONDENCE: "correspondence",
  MEETING: "meetings",
  DECISION: "meetings",
  SUBMISSION: "meetings",
  REQUISITION: "requisitions",
};

export function kindOn(settings: { off?: readonly string[] }, kind: unknown): boolean {
  const capability = KIND_CAPABILITY[coerceRecordKind(kind)];
  return capability === null || capabilityOn(settings, capability);
}

export const CORRESPONDENCE_DIRECTIONS = ["INCOMING", "OUTGOING", "INTERNAL"] as const;
export type CorrespondenceDirection = (typeof CORRESPONDENCE_DIRECTIONS)[number];
export const CORRESPONDENCE_DIRECTION_LABELS: Record<CorrespondenceDirection, string> = {
  INCOMING: "Incoming",
  OUTGOING: "Outgoing",
  INTERNAL: "Internal",
};
export const coerceDirection = (value: unknown): CorrespondenceDirection | null =>
  (CORRESPONDENCE_DIRECTIONS as readonly unknown[]).includes(value) ? (value as CorrespondenceDirection) : null;

export const CORRESPONDENCE_CHANNELS = ["LETTER", "EMAIL", "HAND", "COURIER", "PORTAL", "OTHER"] as const;
export type CorrespondenceChannel = (typeof CORRESPONDENCE_CHANNELS)[number];
export const CORRESPONDENCE_CHANNEL_LABELS: Record<CorrespondenceChannel, string> = {
  LETTER: "Letter (post)",
  EMAIL: "E-mail",
  HAND: "By hand",
  COURIER: "Courier",
  PORTAL: "Online portal",
  OTHER: "Other",
};
export const coerceChannel = (value: unknown): CorrespondenceChannel => pick(CORRESPONDENCE_CHANNELS, value, "LETTER");

export const MEETING_STATUSES = ["SCHEDULED", "HELD", "POSTPONED", "CANCELLED"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];
export const MEETING_STATUS_LABELS: Record<MeetingStatus, string> = {
  SCHEDULED: "Scheduled",
  HELD: "Held",
  POSTPONED: "Postponed",
  CANCELLED: "Cancelled",
};
export const coerceMeetingStatus = (value: unknown): MeetingStatus => pick(MEETING_STATUSES, value, "SCHEDULED");

export const DECISION_CLASSIFICATIONS = ["FOR_APPROVAL", "FOR_NOTING", "FOR_INFORMATION", "FOR_DISCUSSION"] as const;
export type DecisionClassification = (typeof DECISION_CLASSIFICATIONS)[number];
export const DECISION_CLASSIFICATION_LABELS: Record<DecisionClassification, string> = {
  FOR_APPROVAL: "For approval",
  FOR_NOTING: "For noting",
  FOR_INFORMATION: "For information",
  FOR_DISCUSSION: "For discussion",
};
export const coerceClassification = (value: unknown): DecisionClassification => pick(DECISION_CLASSIFICATIONS, value, "FOR_APPROVAL");

export const ACTION_STATUSES = ["OPEN", "IN_PROGRESS", "DONE", "CANCELLED"] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];
export const ACTION_STATUS_LABELS: Record<ActionStatus, string> = {
  OPEN: "Not started",
  IN_PROGRESS: "In progress",
  DONE: "Done",
  CANCELLED: "Cancelled",
};
export const coerceActionStatus = (value: unknown): ActionStatus => pick(ACTION_STATUSES, value, "OPEN");
/** Actions still to do (shown as overdue once past their due date). */
export const LIVE_ACTION_STATUSES: readonly ActionStatus[] = ["OPEN", "IN_PROGRESS"];

export const TITLE_MAX = 200;
export const PARTY_MAX = 200;
