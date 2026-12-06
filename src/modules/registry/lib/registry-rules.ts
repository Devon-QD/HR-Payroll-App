/**
 * Administrative Registry: pure rules and vocabulary (client-safe).
 */

export const REGISTRY_SETTING_CODE = "registry.settings";

export type RegistrySettings = {
  enabled: boolean;
  /** What the organisation calls the workspace ("Registry", "Note Register"…). */
  displayName: string;
};

export const DEFAULT_REGISTRY_SETTINGS: RegistrySettings = {
  enabled: false,
  displayName: "Registry",
};

export function parseRegistrySettings(value: unknown): RegistrySettings {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const name = typeof raw.displayName === "string" ? raw.displayName.trim().slice(0, 40) : "";
  return {
    enabled: raw.enabled === true,
    displayName: name || DEFAULT_REGISTRY_SETTINGS.displayName,
  };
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

export const ISSUANCE_STATUSES = ["DRAFT", "ISSUED", "CANCELLED", "VOIDED", "IMPORTED"] as const;
export type IssuanceStatus = (typeof ISSUANCE_STATUSES)[number];
export const ISSUANCE_STATUS_LABELS: Record<IssuanceStatus, string> = {
  DRAFT: "Draft",
  ISSUED: "Issued",
  CANCELLED: "Cancelled",
  VOIDED: "Voided",
  IMPORTED: "Imported",
};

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
};

export const REFERENCE_TYPE_TEMPLATES: readonly ReferenceTypeTemplate[] = [
  { code: "EC", name: "Executive Council Note", description: "Notes submitted to the Executive Council.", trackingMode: "TRACKING" },
  { code: "SEC", name: "Secretary's Note", description: "Notes submitted to the Secretary.", trackingMode: "TRACKING" },
  { code: "BN", name: "Board Note", description: "Notes submitted to the Board of Directors.", trackingMode: "TRACKING" },
  { code: "CN", name: "Cabinet Note", description: "Notes submitted to Cabinet.", trackingMode: "TRACKING" },
  { code: "MN", name: "Management Note", description: "Notes for management decision.", trackingMode: "TRACKING" },
  { code: "CP", name: "Committee Paper", description: "Papers for a committee.", trackingMode: "TRACKING" },
  { code: "PSS", name: "Permanent Secretary Submission", description: "Submissions to the Permanent Secretary.", trackingMode: "TRACKING" },
  { code: "MEMO", name: "Internal Memorandum", description: "Internal memoranda.", trackingMode: "NUMBERING_ONLY" },
  { code: "ADM", name: "Administrative Submission", description: "General administrative submissions.", trackingMode: "TRACKING" },
  { code: "COR", name: "Official Correspondence", description: "Outgoing official letters.", trackingMode: "NUMBERING_ONLY" },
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
};

export type FieldErrors = Partial<Record<keyof GenerateInput, string>>;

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
    errors.idempotencyKey = "Reload the page and try again.";
  }
  return errors;
}
