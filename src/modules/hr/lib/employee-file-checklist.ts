/**
 * Pure helpers for the standard employee-file document checklist.
 * Status is derived from linked modules + optional per-employee overrides.
 */

export const EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES = [
  "ACADEMIC_CERTIFICATES",
  "COPY_OF_ID",
  "BIRTH_CERTIFICATE",
  "MARRIAGE_CERTIFICATE",
  "ASSUMPTION_OF_DUTY",
  "WORK_PERMIT",
  "POLICE_CERTIFICATE",
  "RESUME",
] as const;

export type EmployeeFileChecklistItemType =
  (typeof EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES)[number];

/** The slots every new organisation starts with (the rest are switched on in Settings). */
export const STANDARD_CHECKLIST_ITEM_TYPES = [
  "ACADEMIC_CERTIFICATES",
  "COPY_OF_ID",
  "BIRTH_CERTIFICATE",
  "MARRIAGE_CERTIFICATE",
  "ASSUMPTION_OF_DUTY",
] as const satisfies ReadonlyArray<EmployeeFileChecklistItemType>;

/**
 * Slots an organisation chooses in Settings → Employment setup. The work
 * permit is not one: it is added for every non-national on its own.
 */
export const CHOOSABLE_CHECKLIST_ITEM_TYPES = [
  "ACADEMIC_CERTIFICATES",
  "COPY_OF_ID",
  "BIRTH_CERTIFICATE",
  "MARRIAGE_CERTIFICATE",
  "POLICE_CERTIFICATE",
  "RESUME",
  "ASSUMPTION_OF_DUTY",
] as const satisfies ReadonlyArray<EmployeeFileChecklistItemType>;

/** Where a checklist slot sits on the CV-style employee file. */
export type EmployeeFileSection = "education" | "personal" | "employment";

export function checklistItemSection(
  itemType: EmployeeFileChecklistItemType,
): EmployeeFileSection {
  switch (itemType) {
    case "ACADEMIC_CERTIFICATES":
      return "education";
    case "COPY_OF_ID":
    case "BIRTH_CERTIFICATE":
    case "MARRIAGE_CERTIFICATE":
    case "WORK_PERMIT":
    case "POLICE_CERTIFICATE":
      return "personal";
    case "RESUME":
    case "ASSUMPTION_OF_DUTY":
      return "employment";
  }
}

/** Short sentence-case name used on the CV-style file and in Settings. */
export function checklistItemShortLabel(
  itemType: EmployeeFileChecklistItemType,
): string {
  switch (itemType) {
    case "ACADEMIC_CERTIFICATES":
      return "Academic certificates";
    case "COPY_OF_ID":
      return "Identification";
    case "BIRTH_CERTIFICATE":
      return "Birth certificate";
    case "MARRIAGE_CERTIFICATE":
      return "Marriage certificate";
    case "ASSUMPTION_OF_DUTY":
      return "Assumption of duty";
    case "WORK_PERMIT":
      return "Work permit";
    case "POLICE_CERTIFICATE":
      return "Police certificate of character";
    case "RESUME":
      return "Résumé at hire";
  }
}

export type EmployeeFileChecklistStatus =
  | "MISSING"
  | "UPLOADED"
  | "NOT_APPLICABLE"
  | "SIGNED"
  | "PENDING";

export type ChecklistSourceKind =
  | "qualification"
  | "credential"
  | "correspondence"
  | "attachment"
  | "manual";

export type ChecklistQualificationCandidate = {
  id: string;
  title: string;
  hasAttachment: boolean;
  employeeVisible: boolean;
};

export type ChecklistCredentialCandidate = {
  id: string;
  name: string;
  hasAttachment: boolean;
  employeeVisible: boolean;
};

export type ChecklistCorrespondenceCandidate = {
  id: string;
  title: string;
  subType: string | null;
  status: string;
  requiresAcknowledgement: boolean;
  acknowledgedAt: Date | string | null;
  employeeVisible: boolean;
};

export type ChecklistOverrideRow = {
  itemType: EmployeeFileChecklistItemType;
  notApplicable: boolean;
  notes: string | null;
  qualificationDocumentId: string | null;
  credentialId: string | null;
  correspondenceId: string | null;
  fileName: string | null;
  storageKey: string | null;
  employeeVisible: boolean;
  assumptionOfDutySignedAt: Date | string | null;
};

const ID_NAME_PATTERN =
  /\b(id|passport|national\s*id|identification|driver'?s?\s*licen[cs]e)\b/i;
const BIRTH_NAME_PATTERN = /birth\s*cert/i;
const MARRIAGE_NAME_PATTERN = /marriage\s*cert/i;
const ASSUMPTION_PATTERN = /assumption[\s_-]+of[\s_-]+duty/i;
const WORK_PERMIT_PATTERN = /work\s*permit/i;
const POLICE_PATTERN = /police|certificate\s+of\s+character/i;

export function checklistItemLabel(
  itemType: EmployeeFileChecklistItemType,
): string {
  switch (itemType) {
    case "ACADEMIC_CERTIFICATES":
      return "Academic Certificates";
    case "COPY_OF_ID":
      return "Copy of your ID";
    case "BIRTH_CERTIFICATE":
      return "Copy of Birth Certificate";
    case "MARRIAGE_CERTIFICATE":
      return "Copy of Marriage Certificate (If Applicable)";
    case "ASSUMPTION_OF_DUTY":
      return "Signed Assumption of Duty forms";
    case "WORK_PERMIT":
      return "Copy of Work Permit";
    case "POLICE_CERTIFICATE":
      return "Police Certificate of Character";
    case "RESUME":
      return "Résumé / CV";
  }
}

export type CredentialChecklistItemType =
  | "COPY_OF_ID"
  | "BIRTH_CERTIFICATE"
  | "MARRIAGE_CERTIFICATE"
  | "WORK_PERMIT"
  | "POLICE_CERTIFICATE";

export function checklistCredentialDefaultName(
  itemType: CredentialChecklistItemType,
): string {
  switch (itemType) {
    case "COPY_OF_ID":
      return "Copy of ID";
    case "BIRTH_CERTIFICATE":
      return "Birth Certificate";
    case "MARRIAGE_CERTIFICATE":
      return "Marriage Certificate";
    case "WORK_PERMIT":
      return "Work Permit";
    case "POLICE_CERTIFICATE":
      return "Police Certificate of Character";
  }
}

export function matchesCredentialForChecklistItem(
  itemType: EmployeeFileChecklistItemType,
  name: string,
): boolean {
  switch (itemType) {
    case "COPY_OF_ID":
      return ID_NAME_PATTERN.test(name);
    case "BIRTH_CERTIFICATE":
      return BIRTH_NAME_PATTERN.test(name);
    case "MARRIAGE_CERTIFICATE":
      return MARRIAGE_NAME_PATTERN.test(name);
    case "WORK_PERMIT":
      return WORK_PERMIT_PATTERN.test(name);
    case "POLICE_CERTIFICATE":
      return POLICE_PATTERN.test(name);
    default:
      return false;
  }
}

export function matchesAssumptionOfDutyCorrespondence(input: {
  title: string;
  subType: string | null;
}): boolean {
  return (
    ASSUMPTION_PATTERN.test(input.title) ||
    (input.subType != null && ASSUMPTION_PATTERN.test(input.subType))
  );
}

export function allowsNotApplicable(
  itemType: EmployeeFileChecklistItemType,
): boolean {
  return (
    itemType === "MARRIAGE_CERTIFICATE" || itemType === "ASSUMPTION_OF_DUTY"
  );
}

export function supportsCredentialUpload(
  itemType: EmployeeFileChecklistItemType,
): itemType is CredentialChecklistItemType {
  return (
    itemType === "COPY_OF_ID" ||
    itemType === "BIRTH_CERTIFICATE" ||
    itemType === "MARRIAGE_CERTIFICATE" ||
    itemType === "WORK_PERMIT" ||
    itemType === "POLICE_CERTIFICATE"
  );
}

/** Slots filed as a plain attachment on the checklist row. */
export function supportsDirectAttachment(
  itemType: EmployeeFileChecklistItemType,
): itemType is "ASSUMPTION_OF_DUTY" | "RESUME" {
  return itemType === "ASSUMPTION_OF_DUTY" || itemType === "RESUME";
}

/** Work permit slot added for non-nationals; required unless a pack says otherwise. */
export function withWorkPermitSlot(
  slots: PackChecklistSlot[],
  isNonNational: boolean,
): PackChecklistSlot[] {
  if (!isNonNational) {
    return slots.filter((slot) => slot.itemType !== "WORK_PERMIT");
  }
  if (slots.some((slot) => slot.itemType === "WORK_PERMIT")) {
    return slots;
  }
  return [
    ...slots,
    { itemType: "WORK_PERMIT", required: true, sortOrder: 25, label: null },
  ];
}

function pickQualification(
  override: ChecklistOverrideRow | undefined,
  qualifications: ChecklistQualificationCandidate[],
): ChecklistQualificationCandidate | null {
  if (override?.qualificationDocumentId) {
    const pinned = qualifications.find(
      (item) => item.id === override.qualificationDocumentId,
    );
    if (pinned) {
      return pinned;
    }
  }

  const withFile = qualifications.find((item) => item.hasAttachment);
  return withFile ?? qualifications[0] ?? null;
}

function pickCredential(
  itemType: EmployeeFileChecklistItemType,
  override: ChecklistOverrideRow | undefined,
  credentials: ChecklistCredentialCandidate[],
): ChecklistCredentialCandidate | null {
  if (override?.credentialId) {
    const pinned = credentials.find((item) => item.id === override.credentialId);
    if (pinned) {
      return pinned;
    }
  }

  const matches = credentials.filter((item) =>
    matchesCredentialForChecklistItem(itemType, item.name),
  );
  const withFile = matches.find((item) => item.hasAttachment);
  return withFile ?? matches[0] ?? null;
}

function pickCorrespondence(
  override: ChecklistOverrideRow | undefined,
  correspondences: ChecklistCorrespondenceCandidate[],
): ChecklistCorrespondenceCandidate | null {
  if (override?.correspondenceId) {
    const pinned = correspondences.find(
      (item) => item.id === override.correspondenceId,
    );
    if (pinned) {
      return pinned;
    }
  }

  const matches = correspondences.filter((item) =>
    matchesAssumptionOfDutyCorrespondence(item),
  );

  const acknowledged = matches.find(
    (item) => item.status === "ACKNOWLEDGED" || item.acknowledgedAt,
  );
  if (acknowledged) {
    return acknowledged;
  }

  const issued = matches.find(
    (item) => item.status === "ISSUED" || item.status === "ACKNOWLEDGED",
  );
  return issued ?? matches[0] ?? null;
}

/** Slot from an EmployeeFilePack (or default fallback). */
export type PackChecklistSlot = {
  itemType: EmployeeFileChecklistItemType;
  required: boolean;
  sortOrder: number;
  label?: string | null;
};

export type ResolvedChecklistItem = {
  itemType: EmployeeFileChecklistItemType;
  label: string;
  status: EmployeeFileChecklistStatus;
  /** Pack-required; optional pack items are shown but excluded from required counts. */
  required: boolean;
  allowsNotApplicable: boolean;
  notApplicable: boolean;
  notes: string | null;
  employeeVisible: boolean;
  sourceKind: ChecklistSourceKind | null;
  linkedLabel: string | null;
  qualificationDocumentId: string | null;
  credentialId: string | null;
  correspondenceId: string | null;
  hasDirectAttachment: boolean;
  assumptionOfDutySignedAt: string | null;
};

/** Default slots when no pack is resolved — marriage optional, rest required. */
export function defaultPackChecklistSlots(): PackChecklistSlot[] {
  return STANDARD_CHECKLIST_ITEM_TYPES.map((itemType, index) => ({
    itemType,
    required: itemType !== "MARRIAGE_CERTIFICATE",
    sortOrder: (index + 1) * 10,
    label: null,
  }));
}

export function resolveEmployeeFileChecklist(input: {
  overrides: ChecklistOverrideRow[];
  qualifications: ChecklistQualificationCandidate[];
  credentials: ChecklistCredentialCandidate[];
  correspondences: ChecklistCorrespondenceCandidate[];
  selfServiceOnly?: boolean;
  /** When set, only these pack slots are rendered (pack variance). */
  packItems?: PackChecklistSlot[];
  /** Non-nationals also need a work permit on file. */
  isNonNational?: boolean;
}): ResolvedChecklistItem[] {
  const overrideByType = new Map(
    input.overrides.map((row) => [row.itemType, row] as const),
  );

  const slots = withWorkPermitSlot(
    input.packItems && input.packItems.length > 0
      ? input.packItems
      : defaultPackChecklistSlots(),
    Boolean(input.isNonNational),
  ).sort((a, b) => a.sortOrder - b.sortOrder);

  return slots.flatMap((slot): ResolvedChecklistItem[] => {
    const itemType = slot.itemType;
    const override = overrideByType.get(itemType);
    const employeeVisible = override?.employeeVisible ?? true;

    if (input.selfServiceOnly && !employeeVisible) {
      return [];
    }

    const base = {
      itemType,
      label:
        slot.label && slot.label.trim().length > 0
          ? slot.label.trim()
          : checklistItemLabel(itemType),
      required: slot.required,
      allowsNotApplicable: allowsNotApplicable(itemType),
      notApplicable: override?.notApplicable ?? false,
      notes: input.selfServiceOnly ? null : (override?.notes ?? null),
      employeeVisible,
      qualificationDocumentId: null as string | null,
      credentialId: null as string | null,
      correspondenceId: null as string | null,
      hasDirectAttachment: Boolean(override?.storageKey && override?.fileName),
      assumptionOfDutySignedAt: override?.assumptionOfDutySignedAt
        ? new Date(override.assumptionOfDutySignedAt).toISOString()
        : null,
    };

    if (override?.notApplicable) {
      return [
        {
          ...base,
          status: "NOT_APPLICABLE" as const,
          sourceKind: null,
          linkedLabel: null,
        },
      ];
    }

    if (itemType === "ACADEMIC_CERTIFICATES") {
      const visibleQualifications = input.selfServiceOnly
        ? input.qualifications.filter((item) => item.employeeVisible)
        : input.qualifications;
      const picked = pickQualification(override, visibleQualifications);

      if (picked?.hasAttachment || (picked && !input.selfServiceOnly)) {
        const uploaded =
          picked.hasAttachment || Boolean(override?.storageKey);
        return [
          {
            ...base,
            status: uploaded ? "UPLOADED" : "MISSING",
            sourceKind: "qualification",
            linkedLabel: picked.title,
            qualificationDocumentId: picked.id,
            hasDirectAttachment:
              base.hasDirectAttachment || picked.hasAttachment,
          },
        ];
      }

      if (base.hasDirectAttachment) {
        return [
          {
            ...base,
            status: "UPLOADED",
            sourceKind: "attachment",
            linkedLabel: override?.fileName ?? "Attachment",
          },
        ];
      }

      return [
        {
          ...base,
          status: "MISSING",
          sourceKind: null,
          linkedLabel: null,
        },
      ];
    }

    if (itemType === "RESUME") {
      return [
        base.hasDirectAttachment
          ? {
              ...base,
              status: "UPLOADED" as const,
              sourceKind: "attachment" as const,
              linkedLabel: override?.fileName ?? "Résumé",
            }
          : {
              ...base,
              status: "MISSING" as const,
              sourceKind: null,
              linkedLabel: null,
            },
      ];
    }

    if (supportsCredentialUpload(itemType)) {
      const visibleCredentials = input.selfServiceOnly
        ? input.credentials.filter((item) => item.employeeVisible)
        : input.credentials;
      const picked = pickCredential(itemType, override, visibleCredentials);

      if (picked?.hasAttachment) {
        return [
          {
            ...base,
            status: "UPLOADED",
            sourceKind: "credential",
            linkedLabel: picked.name,
            credentialId: picked.id,
            hasDirectAttachment: true,
          },
        ];
      }

      if (base.hasDirectAttachment) {
        return [
          {
            ...base,
            status: "UPLOADED",
            sourceKind: "attachment",
            linkedLabel: override?.fileName ?? "Attachment",
          },
        ];
      }

      if (picked) {
        return [
          {
            ...base,
            status: "MISSING",
            sourceKind: "credential",
            linkedLabel: picked.name,
            credentialId: picked.id,
          },
        ];
      }

      return [
        {
          ...base,
          status: "MISSING",
          sourceKind: null,
          linkedLabel: null,
        },
      ];
    }

    // ASSUMPTION_OF_DUTY
    if (override?.assumptionOfDutySignedAt) {
      return [
        {
          ...base,
          status: "SIGNED",
          sourceKind: "manual",
          linkedLabel: "Marked signed by HR",
        },
      ];
    }

    const visibleLetters = input.selfServiceOnly
      ? input.correspondences.filter((item) => item.employeeVisible)
      : input.correspondences;
    const letter = pickCorrespondence(override, visibleLetters);

    if (letter) {
      const signed =
        letter.status === "ACKNOWLEDGED" || Boolean(letter.acknowledgedAt);

      if (signed) {
        return [
          {
            ...base,
            status: "SIGNED",
            sourceKind: "correspondence",
            linkedLabel: letter.title,
            correspondenceId: letter.id,
          },
        ];
      }

      if (letter.status === "ISSUED") {
        return [
          {
            ...base,
            status: "PENDING",
            sourceKind: "correspondence",
            linkedLabel: letter.title,
            correspondenceId: letter.id,
          },
        ];
      }

      return [
        {
          ...base,
          status: "MISSING",
          sourceKind: "correspondence",
          linkedLabel: letter.title,
          correspondenceId: letter.id,
        },
      ];
    }

    if (base.hasDirectAttachment) {
      return [
        {
          ...base,
          status: "UPLOADED",
          sourceKind: "attachment",
          linkedLabel: override?.fileName ?? "Signed form",
        },
      ];
    }

    return [
      {
        ...base,
        status: "MISSING",
        sourceKind: null,
        linkedLabel: null,
      },
    ];
  });
}

export function checklistStatusLabel(
  status: EmployeeFileChecklistStatus,
): string {
  switch (status) {
    case "MISSING":
      return "Missing";
    case "UPLOADED":
      return "Uploaded";
    case "NOT_APPLICABLE":
      return "Not applicable";
    case "SIGNED":
      return "Signed";
    case "PENDING":
      return "Awaiting approval";
  }
}

export function checklistItemTypeForUpdateRequest(
  requestType: string,
): EmployeeFileChecklistItemType | null {
  switch (requestType) {
    case "QUALIFICATION_UPDATE":
      return "ACADEMIC_CERTIFICATES";
    case "COPY_OF_ID":
      return "COPY_OF_ID";
    case "BIRTH_CERTIFICATE":
      return "BIRTH_CERTIFICATE";
    default:
      return null;
  }
}

/** Uploaded file requests waiting on HR should not stay “Missing”. */
export function applyPendingFileUpdateRequests<
  T extends { itemType: EmployeeFileChecklistItemType; status: EmployeeFileChecklistStatus },
>(
  items: T[],
  pendingRequests: ReadonlyArray<{ requestType: string; hasAttachment: boolean }>,
): T[] {
  const pendingTypes = new Set(
    pendingRequests
      .filter((request) => request.hasAttachment)
      .map((request) => checklistItemTypeForUpdateRequest(request.requestType))
      .filter((itemType): itemType is EmployeeFileChecklistItemType =>
        Boolean(itemType),
      ),
  );

  if (pendingTypes.size === 0) {
    return items;
  }

  return items.map((item) => {
    if (item.status !== "MISSING" || !pendingTypes.has(item.itemType)) {
      return item;
    }

    return { ...item, status: "PENDING" };
  });
}

/** Satisfied for onboarding/completeness: uploaded, signed, or marked N/A. */
export function isChecklistItemSatisfied(
  status: EmployeeFileChecklistStatus,
): boolean {
  return (
    status === "UPLOADED" ||
    status === "SIGNED" ||
    status === "NOT_APPLICABLE"
  );
}

/**
 * Identity / standing file docs that carry across contracts.
 * Assumption of duty is excluded — a new engagement often needs a fresh letter
 * (tracked separately as ISSUE_ASSUMPTION_OF_DUTY).
 */
export const CROSS_CONTRACT_FILE_ITEM_TYPES = [
  "ACADEMIC_CERTIFICATES",
  "COPY_OF_ID",
  "BIRTH_CERTIFICATE",
  "MARRIAGE_CERTIFICATE",
  "WORK_PERMIT",
  "POLICE_CERTIFICATE",
  "RESUME",
] as const satisfies ReadonlyArray<EmployeeFileChecklistItemType>;

export type CrossContractFileAssessment = {
  /** All standing file slots satisfied (excl. assumption of duty). */
  standingDocsComplete: boolean;
  missingLabels: string[];
  missingItemTypes: EmployeeFileChecklistItemType[];
};

/**
 * Whether standing employee-file documents are already on file for a
 * continuing employee (renewal / subsequent contract onboarding).
 */
export function assessStandingEmployeeFileDocs(
  items: Array<{
    itemType: EmployeeFileChecklistItemType;
    label: string;
    status: EmployeeFileChecklistStatus;
    /** Slots the pack marks optional never hold this up. */
    required?: boolean;
  }>,
): CrossContractFileAssessment {
  const standing = items.filter(
    (item) =>
      item.required !== false &&
      (CROSS_CONTRACT_FILE_ITEM_TYPES as readonly string[]).includes(
        item.itemType,
      ),
  );
  const missing = standing.filter(
    (item) => !isChecklistItemSatisfied(item.status),
  );

  return {
    standingDocsComplete: standing.length > 0 && missing.length === 0,
    missingLabels: missing.map((item) => item.label),
    missingItemTypes: missing.map((item) => item.itemType),
  };
}

export type ChecklistCompletenessSummary = {
  /** Required items that count as done (incl. N/A). */
  completeCount: number;
  /** Required checklist slots from the applicable pack. */
  totalCount: number;
  /** 0–100 integer percent. */
  percentComplete: number;
  isComplete: boolean;
  missingItemTypes: EmployeeFileChecklistItemType[];
  missingLabels: string[];
};

/**
 * Completeness treats N/A as satisfied so optional items do not block
 * onboarding progress. PENDING and MISSING remain incomplete.
 *
 * By default only pack-required slots count (`required !== false`). Pass
 * `{ requiredOnly: false }` to include optional pack items in the denominator.
 */
export function summarizeChecklistCompleteness(
  items: Array<{
    itemType: EmployeeFileChecklistItemType;
    label: string;
    status: EmployeeFileChecklistStatus;
    required?: boolean;
  }>,
  options?: { requiredOnly?: boolean },
): ChecklistCompletenessSummary {
  const requiredOnly = options?.requiredOnly !== false;
  const scoped = requiredOnly
    ? items.filter((item) => item.required !== false)
    : items;
  const totalCount = scoped.length;
  const completeCount = scoped.filter((item) =>
    isChecklistItemSatisfied(item.status),
  ).length;
  const missing = scoped.filter(
    (item) => !isChecklistItemSatisfied(item.status),
  );

  return {
    completeCount,
    totalCount,
    percentComplete:
      totalCount === 0 ? 100 : Math.round((completeCount / totalCount) * 100),
    isComplete: totalCount > 0 && completeCount === totalCount,
    missingItemTypes: missing.map((item) => item.itemType),
    missingLabels: missing.map((item) => item.label),
  };
}

/** UI copy for pack-required progress, e.g. "Required (3/4)". */
export function formatRequiredCompletenessLabel(
  summary: Pick<ChecklistCompletenessSummary, "completeCount" | "totalCount">,
): string {
  return `Required (${summary.completeCount}/${summary.totalCount})`;
}

/**
 * ID, birth, and marriage scans live on the file checklist. Keep only
 * leftover licences (work permit, professional cert, etc.) for extras.
 */
export function excludeChecklistLinkedCredentials<T extends { id: string }>(
  credentials: T[],
  checklistItems: ReadonlyArray<{ credentialId: string | null }>,
): T[] {
  const linked = new Set(
    checklistItems
      .map((item) => item.credentialId)
      .filter((id): id is string => Boolean(id)),
  );

  return credentials.filter((item) => !linked.has(item.id));
}
