/**
 * The employee file laid out like a CV: career here, education (highest
 * first), credentials, training, then personal and employment documents and
 * letters. Pure: the page loads the records, this decides the rows, their
 * order, their small tags and what their ⋯ menu offers.
 */

import type { CorrespondenceListItem } from "@/src/modules/hr/data/get-employee-correspondence";
import type {
  CredentialListItem,
  QualificationDocumentListItem,
  TrainingListItem,
} from "@/src/modules/hr/data/get-employee-file-extras";
import {
  checklistItemLabel,
  checklistItemSection,
  checklistItemShortLabel,
  excludeChecklistLinkedCredentials,
  supportsCredentialUpload,
  supportsDirectAttachment,
  type EmployeeFileChecklistItemType,
  type EmployeeFileChecklistStatus,
} from "@/src/modules/hr/lib/employee-file-checklist";
import type { EmployeeFileFacet } from "@/src/modules/hr/lib/employee-file-index";
import { sortQualificationDocumentsByAuthority } from "@/src/modules/hr/lib/qualification-document-authority";
import {
  formatQualificationSubjectSummary,
  qualificationDocumentTypeDisplayLabel,
  qualificationUsesSubjectEntries,
} from "@/src/modules/hr/lib/qualification-document-labels";
import {
  SELF_UPLOAD_CHECKLIST_ITEM_TYPES,
  type DeleteEntryKind,
} from "@/src/modules/hr/lib/employee-file-delete";
import type { StoredFileVersionEntry } from "@/src/modules/hr/lib/stored-file-version-chain";

export type CvTagTone = "danger" | "warning" | "neutral";
export type CvTag = { label: string; tone: CvTagTone };

export type CvVersionsRef =
  | { kind: "qualification"; id: string }
  | { kind: "credential"; id: string }
  | { kind: "training"; id: string }
  | { kind: "checklist"; id: string; itemType: EmployeeFileChecklistItemType };

/** What a row's ⋯ menu offers. Every field is optional; the menu shows what is set. */
export type CvRowActions = {
  /** Opens the document in a viewer. */
  view?: { href: string; mimeType: string | null };
  download?: string;
  /** Link to a page (letters, job changes). */
  open?: { href: string; label: string };
  edit?: string;
  /** Upload or replace the file of a required-document slot. */
  upload?: {
    kind: "credential" | "direct";
    itemType: EmployeeFileChecklistItemType;
    replace: boolean;
  };
  add?: { href: string; label: string };
  notApplicable?: { itemType: EmployeeFileChecklistItemType; set: boolean };
  signed?: { clear: boolean };
  newLetter?: string;
  versions?: { ref: CvVersionsRef; versions: StoredFileVersionEntry[] };
  /** HR only: take this entry (or the slot's own file) off the file. */
  delete?: { kind: DeleteEntryKind; id: string; what: string; self?: boolean };
};

export type CvRow = {
  key: string;
  title: string;
  /** Lines under the title, quiet. */
  lines: string[];
  /** Right-hand date column, CV style. */
  when: string | null;
  tags: CvTag[];
  actions: CvRowActions;
  testId?: string;
};

export type CvSectionKey =
  | "career"
  | "education"
  | "credentials"
  | "training"
  | "personal"
  | "employment"
  | "letters";

export type CvSection = {
  key: CvSectionKey;
  title: string;
  rows: CvRow[];
  /** Shown when there are no rows. Null hides the empty section. */
  empty: string | null;
};

export type CvChecklistItem = {
  itemType: EmployeeFileChecklistItemType;
  label: string;
  status: EmployeeFileChecklistStatus;
  required: boolean;
  allowsNotApplicable: boolean;
  notApplicable: boolean;
  employeeVisible: boolean;
  sourceKind: string | null;
  linkedLabel: string | null;
  linkedHref: string | null;
  credentialId: string | null;
  qualificationDocumentId: string | null;
  checklistItemId: string | null;
  downloadHref: string | null;
  details: {
    referenceNumber: string | null;
    issueDate: string | null;
    expiryDate: string | null;
    expiryStatus: "EXPIRED" | "EXPIRING" | "OK";
    addedByUserId?: string | null;
  } | null;
  versions: StoredFileVersionEntry[];
};

export type CvCareerLine = {
  key: string;
  title: string;
  detail: string | null;
  from: string;
  to: string | null;
  href: string | null;
};

export type CvInput = {
  employeeId: string;
  /** HR may add, upload, edit and mark; others only view and download. */
  canManage: boolean;
  /** Employee self-service: links go to their own pages. */
  selfService?: boolean;
  /** Self-service: the signed-in user, who may delete what they added. */
  selfUserId?: string | null;
  facet: EmployeeFileFacet;
  idType: string | null;
  career: CvCareerLine[];
  qualifications: QualificationDocumentListItem[];
  credentials: CredentialListItem[];
  trainingRecords: TrainingListItem[];
  checklist: CvChecklistItem[];
  letters: CorrespondenceListItem[];
  letterHref: (id: string) => string;
  formatDate: (iso: string) => string;
};

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** "Mar 2026" from an ISO date. */
export function monthYear(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const [year, month] = iso.split("-");
  const index = Number(month) - 1;
  if (!year || Number.isNaN(index) || index < 0 || index > 11) return null;
  return `${MONTHS[index]} ${year}`;
}

function yearOf(iso: string | null | undefined): string | null {
  return iso ? iso.slice(0, 4) : null;
}

function expiryTag(status: "EXPIRED" | "EXPIRING" | "OK"): CvTag | null {
  if (status === "EXPIRED") return { label: "Expired", tone: "danger" };
  if (status === "EXPIRING") return { label: "Expiring soon", tone: "warning" };
  return null;
}

function hrOnlyTag(canManage: boolean, employeeVisible: boolean): CvTag | null {
  return canManage && !employeeVisible ? { label: "HR only", tone: "neutral" } : null;
}

function compact<T>(values: Array<T | null | undefined | false>): T[] {
  return values.filter((value): value is T => Boolean(value));
}

export function idTypeLabel(idType: string | null): string | null {
  switch (idType) {
    case "NATIONAL_ID":
      return "National ID";
    case "DRIVERS_PERMIT":
      return "Driver's permit";
    case "NON_NATIONAL":
      return "Passport or foreign ID";
    default:
      return null;
  }
}

// ---------------------------------------------------------------- facets

function checklistMatchesFacet(item: CvChecklistItem, facet: EmployeeFileFacet) {
  switch (facet) {
    case "all":
      return true;
    case "records":
    case "letters":
      return false;
    case "incomplete":
      return item.status === "MISSING" || item.status === "PENDING";
    case "expiring":
      return item.details != null && item.details.expiryStatus !== "OK";
    case "needsAck":
      return item.itemType === "ASSUMPTION_OF_DUTY" && item.status === "PENDING";
    case "confidential":
      return !item.employeeVisible;
  }
}

// ---------------------------------------------------------------- rows

function qualificationRow(item: QualificationDocumentListItem, input: CvInput): CvRow {
  const typeLabel = qualificationDocumentTypeDisplayLabel({
    documentType: item.documentType,
    qualificationSubtype: item.qualificationSubtype,
    customTypeLabel: item.customTypeLabel,
    degreeType: item.degreeType,
  });
  const programme = item.programme?.trim() || null;
  const title =
    programme && !item.title.toLowerCase().includes(programme.toLowerCase())
      ? `${item.title} in ${programme}`
      : item.title;
  const subjects =
    qualificationUsesSubjectEntries(item.documentType) && item.entries.length > 0
      ? formatQualificationSubjectSummary(item.entries, {
          documentType: item.documentType,
          qualificationSubtype: item.qualificationSubtype,
        })
      : null;
  const year = item.year != null ? String(item.year) : yearOf(item.issueDate);

  return {
    key: `qualification:${item.id}`,
    testId: `cv-qualification-${item.id}`,
    title,
    lines: compact([
      compact([
        typeLabel !== item.title ? typeLabel : null,
        item.awardClass?.trim() || null,
        item.issuer?.trim() || null,
      ]).join(" · ") || null,
      subjects,
      input.canManage && item.notes ? `HR notes: ${item.notes}` : null,
    ]),
    when: item.inProgress ? (year ? `Expected ${year}` : "Studying") : year,
    tags: compact([
      item.inProgress ? { label: "Studying", tone: "neutral" as const } : null,
      !item.hasAttachment ? { label: "No copy on file", tone: "warning" as const } : null,
      hrOnlyTag(input.canManage, item.employeeVisible),
    ]),
    actions: {
      view: item.downloadHref ? { href: item.downloadHref, mimeType: item.mimeType } : undefined,
      download: item.downloadHref ?? undefined,
      edit: input.canManage
        ? `/people/employees/${input.employeeId}/qualifications/${item.id}/edit`
        : undefined,
      versions:
        input.canManage && item.versions.length > 1
          ? { ref: { kind: "qualification", id: item.id }, versions: item.versions }
          : undefined,
      delete: input.canManage
        ? { kind: "qualification", id: item.id, what: "this qualification and its certificate" }
        : undefined,
    },
  };
}

function addedBySelf(input: CvInput, addedByUserId: string | null | undefined): boolean {
  return Boolean(input.selfService && input.selfUserId && addedByUserId === input.selfUserId);
}

function credentialRow(item: CredentialListItem, input: CvInput): CvRow {
  return {
    key: `credential:${item.id}`,
    testId: `cv-credential-${item.id}`,
    title: item.name,
    lines: compact([
      compact([
        item.issuer,
        item.referenceNumber ? `No. ${item.referenceNumber}` : null,
        item.expiryDate ? `Expires ${input.formatDate(item.expiryDate)}` : null,
      ]).join(" · ") || null,
    ]),
    when: yearOf(item.issueDate),
    tags: compact([
      item.standing === "replaced" ? { label: "Replaced", tone: "neutral" as const } : null,
      item.standing === "not-needed" ? { label: "Not needed", tone: "neutral" as const } : null,
      expiryTag(item.expiryStatus),
      !item.hasAttachment && !item.standing ? { label: "No copy on file", tone: "warning" as const } : null,
      hrOnlyTag(input.canManage, item.employeeVisible),
    ]),
    actions: {
      view: item.downloadHref ? { href: item.downloadHref, mimeType: item.mimeType } : undefined,
      download: item.downloadHref ?? undefined,
      edit: input.canManage
        ? `/people/employees/${input.employeeId}/credentials/${item.id}/edit`
        : undefined,
      versions:
        input.canManage && item.versions.length > 1
          ? { ref: { kind: "credential", id: item.id }, versions: item.versions }
          : undefined,
      delete: input.canManage
        ? { kind: "credential", id: item.id, what: "this credential and its copy" }
        : addedBySelf(input, item.addedByUserId)
          ? { kind: "credential", id: item.id, what: "this credential and its copy", self: true }
          : undefined,
    },
  };
}

function trainingRow(item: TrainingListItem, input: CvInput): CvRow {
  return {
    key: `training:${item.id}`,
    testId: `cv-training-${item.id}`,
    title: item.courseName,
    lines: compact([
      compact([
        item.provider,
        item.expiryDate ? `Valid until ${input.formatDate(item.expiryDate)}` : null,
      ]).join(" · ") || null,
    ]),
    when: monthYear(item.completedAt),
    tags: compact([
      item.standing === "replaced" ? { label: "Replaced", tone: "neutral" as const } : null,
      item.standing === "not-needed" ? { label: "Not needed", tone: "neutral" as const } : null,
      expiryTag(item.expiryStatus),
      !item.hasAttachment && !item.standing ? { label: "No copy on file", tone: "warning" as const } : null,
      hrOnlyTag(input.canManage, item.employeeVisible),
    ]),
    actions: {
      view: item.downloadHref ? { href: item.downloadHref, mimeType: item.mimeType } : undefined,
      download: item.downloadHref ?? undefined,
      edit: input.canManage
        ? `/people/employees/${input.employeeId}/training/${item.id}/edit`
        : undefined,
      versions:
        input.canManage && item.versions.length > 1
          ? { ref: { kind: "training", id: item.id }, versions: item.versions }
          : undefined,
      delete: input.canManage
        ? { kind: "training", id: item.id, what: "this training record and its certificate" }
        : undefined,
    },
  };
}

function checklistStatusTag(item: CvChecklistItem): CvTag | null {
  switch (item.status) {
    case "UPLOADED":
    case "SIGNED":
      return null;
    case "NOT_APPLICABLE":
      return { label: "Not applicable", tone: "neutral" };
    case "PENDING":
      return item.itemType === "ASSUMPTION_OF_DUTY"
        ? { label: "Waiting for signature", tone: "warning" }
        : { label: "Sent in, to review", tone: "warning" };
    case "MISSING":
      if (!item.required) return { label: "Optional", tone: "neutral" };
      return item.itemType === "ASSUMPTION_OF_DUTY"
        ? { label: "Not signed", tone: "danger" }
        : { label: "Missing", tone: "danger" };
  }
}

/** The pack's own wording when an organisation renamed a slot, else the short name. */
function checklistTitle(item: CvChecklistItem): string {
  return item.label === checklistItemLabel(item.itemType)
    ? checklistItemShortLabel(item.itemType)
    : item.label;
}

function checklistRow(item: CvChecklistItem, input: CvInput): CvRow {
  const details = item.details;
  const isId = item.itemType === "COPY_OF_ID";
  const lines = compact([
    compact([
      isId ? idTypeLabel(input.idType) : null,
      details?.referenceNumber ? `No. ${details.referenceNumber}` : null,
      details?.expiryDate ? `Expires ${input.formatDate(details.expiryDate)}` : null,
    ]).join(" · ") || null,
    item.itemType === "ASSUMPTION_OF_DUTY" && item.status !== "MISSING"
      ? item.linkedLabel
      : null,
  ]);
  const manage = input.canManage;
  // Employees fill their own ID slots while empty or holding their own copy.
  const ownCopy =
    item.sourceKind === "credential" && Boolean(item.credentialId) &&
    addedBySelf(input, details?.addedByUserId);
  const selfUpload =
    !manage &&
    Boolean(input.selfService) &&
    SELF_UPLOAD_CHECKLIST_ITEM_TYPES.includes(item.itemType) &&
    item.status !== "NOT_APPLICABLE" &&
    (!item.credentialId || ownCopy);
  const satisfied = item.status === "UPLOADED" || item.status === "SIGNED";
  const notApplicable = item.status === "NOT_APPLICABLE";
  const letterOpen =
    item.sourceKind === "correspondence" && item.linkedHref
      ? { href: item.linkedHref, label: "Open letter" }
      : undefined;

  return {
    key: `checklist:${item.itemType}`,
    testId: `cv-slot-${item.itemType}`,
    title: checklistTitle(item),
    lines,
    when: yearOf(details?.issueDate),
    tags: compact([
      checklistStatusTag(item),
      details ? expiryTag(details.expiryStatus) : null,
      hrOnlyTag(manage, item.employeeVisible),
    ]),
    actions: {
      view: item.downloadHref ? { href: item.downloadHref, mimeType: null } : undefined,
      download: item.downloadHref ?? undefined,
      open: letterOpen,
      edit:
        manage && item.credentialId && item.sourceKind === "credential"
          ? `/people/employees/${input.employeeId}/credentials/${item.credentialId}/edit`
          : undefined,
      upload:
        manage && !notApplicable && supportsCredentialUpload(item.itemType)
          ? { kind: "credential", itemType: item.itemType, replace: satisfied }
          : manage && !notApplicable && supportsDirectAttachment(item.itemType)
            ? { kind: "direct", itemType: item.itemType, replace: Boolean(item.downloadHref) }
            : selfUpload
              ? { kind: "credential", itemType: item.itemType, replace: ownCopy }
              : undefined,
      notApplicable:
        manage && item.allowsNotApplicable
          ? { itemType: item.itemType, set: !item.notApplicable }
          : undefined,
      signed:
        manage && item.itemType === "ASSUMPTION_OF_DUTY" && !notApplicable
          ? { clear: item.status === "SIGNED" && item.sourceKind === "manual" }
          : undefined,
      newLetter:
        manage && item.itemType === "ASSUMPTION_OF_DUTY" && !satisfied
          ? `/people/employees/${input.employeeId}/documents/new`
          : undefined,
      versions:
        manage && item.versions.length > 1
          ? item.sourceKind === "attachment" && item.checklistItemId
            ? {
                ref: { kind: "checklist", id: item.checklistItemId, itemType: item.itemType },
                versions: item.versions,
              }
            : item.sourceKind === "credential" && item.credentialId
              ? { ref: { kind: "credential", id: item.credentialId }, versions: item.versions }
              : undefined
          : undefined,
      delete: !manage
        ? ownCopy && item.credentialId
          ? {
              kind: "credential",
              id: item.credentialId,
              what: "the copy you uploaded; it shows as missing again",
              self: true,
            }
          : undefined
        : item.sourceKind === "credential" && item.credentialId
          ? {
              kind: "credential",
              id: item.credentialId,
              what: "this document and its details; the slot shows as missing again",
            }
          : item.sourceKind === "attachment" && item.downloadHref
            ? {
                kind: "slotFile",
                id: item.itemType,
                what:
                  item.itemType === "ASSUMPTION_OF_DUTY"
                    ? "the uploaded signed form; it shows as not signed again"
                    : "the uploaded file; the slot shows as missing again",
              }
            : undefined,
    },
  };
}

function letterRow(item: CorrespondenceListItem, input: CvInput): CvRow {
  const href = input.letterHref(item.id);
  const category = item.category
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
  return {
    key: `letter:${item.id}`,
    testId: `cv-letter-${item.id}`,
    title: item.title,
    lines: [compact([category, item.subType]).join(" · ")].filter(Boolean),
    when: input.formatDate(item.effectiveDate),
    tags: compact([
      item.isAckOverdue
        ? { label: "Acknowledgement overdue", tone: "danger" as const }
        : item.canAcknowledge
          ? { label: "Needs acknowledgement", tone: "warning" as const }
          : null,
      item.status === "DRAFT" ? { label: "Draft", tone: "neutral" as const } : null,
      hrOnlyTag(input.canManage, item.employeeVisible),
    ]),
    actions: { open: { href, label: "Open letter" } },
  };
}

function careerRow(line: CvCareerLine): CvRow {
  const from = monthYear(line.from);
  const to = line.to ? monthYear(line.to) : "now";
  return {
    key: `career:${line.key}`,
    title: line.title,
    lines: compact([line.detail]),
    when: from ? `${from} – ${to}` : null,
    tags: [],
    actions: line.href ? { open: { href: line.href, label: "Open" } } : {},
  };
}

// ---------------------------------------------------------------- sections

/** Credentials newest first; those without an issue date last. */
function byIssueDateDesc(a: CredentialListItem, b: CredentialListItem) {
  if (a.issueDate === b.issueDate) return a.name.localeCompare(b.name);
  if (!a.issueDate) return 1;
  if (!b.issueDate) return -1;
  return b.issueDate.localeCompare(a.issueDate);
}

export function buildEmployeeFileCv(input: CvInput): CvSection[] {
  const all = input.facet === "all";
  const checklist = input.checklist.filter((item) =>
    checklistMatchesFacet(item, input.facet),
  );
  const slots = (section: "education" | "personal" | "employment") =>
    checklist.filter((item) => checklistItemSection(item.itemType) === section);

  // Certificates for ID, birth, marriage and the like are filed through
  // their slot, so they are not listed again as professional credentials.
  const credentials = excludeChecklistLinkedCredentials(
    input.credentials,
    input.checklist,
  ).sort(byIssueDateDesc);

  const educationRows = sortQualificationDocumentsByAuthority(
    input.qualifications,
  ).map((item) => qualificationRow(item, input));
  const academicSlot = slots("education")[0];
  if (educationRows.length === 0 && academicSlot) {
    educationRows.push({
      key: "checklist:ACADEMIC_CERTIFICATES",
      testId: "cv-slot-ACADEMIC_CERTIFICATES",
      title: "No qualifications on file",
      lines: [],
      when: null,
      tags: compact([checklistStatusTag(academicSlot)]),
      actions: {
        add: input.canManage
          ? {
              href: `/people/employees/${input.employeeId}/qualifications/new`,
              label: "Add qualification",
            }
          : undefined,
        notApplicable:
          input.canManage && academicSlot.allowsNotApplicable
            ? { itemType: academicSlot.itemType, set: !academicSlot.notApplicable }
            : undefined,
      },
    });
  }

  const sections: CvSection[] = [
    {
      key: "career",
      title: "Career with us",
      rows: all ? input.career.map(careerRow) : [],
      empty: null,
    },
    {
      key: "education",
      title: "Education",
      rows: educationRows,
      empty: all ? "No qualifications on file." : null,
    },
    {
      key: "credentials",
      title: "Professional credentials and licences",
      rows: credentials.map((item) => credentialRow(item, input)),
      empty: null,
    },
    {
      key: "training",
      title: "Training",
      rows: input.trainingRecords.map((item) => trainingRow(item, input)),
      empty: null,
    },
    {
      key: "personal",
      title: "Personal documents",
      rows: slots("personal").map((item) => checklistRow(item, input)),
      empty: null,
    },
    {
      key: "employment",
      title: "Employment documents",
      rows: slots("employment").map((item) => checklistRow(item, input)),
      empty: null,
    },
    {
      key: "letters",
      title: "Letters",
      rows: input.letters.map((item) => letterRow(item, input)),
      empty: null,
    },
  ];

  return sections.filter((section) => section.rows.length > 0 || section.empty);
}

/** "3 of 5 required on file · 2 missing" */
export function cvSummaryLine(summary: {
  completeCount: number;
  totalCount: number;
}): string {
  if (summary.totalCount === 0) return "Nothing required for this file";
  const missing = summary.totalCount - summary.completeCount;
  return missing === 0
    ? `All ${summary.totalCount} required documents on file`
    : `${summary.completeCount} of ${summary.totalCount} required on file · ${missing} missing`;
}
