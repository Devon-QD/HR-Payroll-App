import type { CorrespondenceListItem } from "@/src/modules/hr/data/get-employee-correspondence";
import type {
  CredentialListItem,
  QualificationDocumentListItem,
  TrainingListItem,
} from "@/src/modules/hr/data/get-employee-file-extras";

export const EMPLOYEE_FILE_FACETS = [
  "all",
  "incomplete",
  "expiring",
  "needsAck",
  "confidential",
  "letters",
  "records",
] as const;

export type EmployeeFileFacet = (typeof EMPLOYEE_FILE_FACETS)[number];

export const EMPLOYEE_FILE_FACET_LABELS: Record<EmployeeFileFacet, string> = {
  all: "All",
  incomplete: "Incomplete",
  expiring: "Expiring",
  needsAck: "Needs ack",
  confidential: "HR confidential",
  letters: "Letters",
  records: "Records",
};

export function parseEmployeeFileFacet(
  value: string | undefined,
): EmployeeFileFacet {
  if (
    value &&
    (EMPLOYEE_FILE_FACETS as readonly string[]).includes(value)
  ) {
    return value as EmployeeFileFacet;
  }
  return "all";
}

function retentionExpiringSoon(retentionUntil: string | null): boolean {
  if (!retentionUntil) {
    return false;
  }
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const until = new Date(`${retentionUntil}T00:00:00.000Z`);
  if (Number.isNaN(until.getTime()) || until.getTime() < today.getTime()) {
    return false;
  }
  const windowEnd = new Date(today);
  windowEnd.setUTCDate(windowEnd.getUTCDate() + 30);
  return until.getTime() <= windowEnd.getTime();
}

export function letterMatchesFacet(
  letter: CorrespondenceListItem,
  facet: EmployeeFileFacet,
): boolean {
  switch (facet) {
    case "all":
      return true;
    case "letters":
      return true;
    case "records":
      return false;
    case "incomplete":
      return false;
    case "expiring":
      return retentionExpiringSoon(letter.retentionUntil);
    case "needsAck":
      return letter.isAckOverdue || letter.canAcknowledge;
    case "confidential":
      return !letter.employeeVisible;
  }
}

export function qualificationMatchesFacet(
  item: QualificationDocumentListItem,
  facet: EmployeeFileFacet,
): boolean {
  switch (facet) {
    case "all":
    case "records":
      return true;
    case "letters":
    case "needsAck":
    case "expiring":
      return false;
    case "incomplete":
      return !item.hasAttachment;
    case "confidential":
      return !item.employeeVisible;
  }
}

export function credentialMatchesFacet(
  item: CredentialListItem,
  facet: EmployeeFileFacet,
): boolean {
  switch (facet) {
    case "all":
    case "records":
      return true;
    case "letters":
    case "needsAck":
      return false;
    case "incomplete":
      return !item.hasAttachment;
    case "expiring":
      return (
        item.expiryStatus === "EXPIRING" || item.expiryStatus === "EXPIRED"
      );
    case "confidential":
      return !item.employeeVisible;
  }
}

export function trainingMatchesFacet(
  item: TrainingListItem,
  facet: EmployeeFileFacet,
): boolean {
  switch (facet) {
    case "all":
    case "records":
      return true;
    case "letters":
    case "needsAck":
      return false;
    case "incomplete":
      return !item.hasAttachment;
    case "expiring":
      return (
        item.expiryStatus === "EXPIRING" || item.expiryStatus === "EXPIRED"
      );
    case "confidential":
      return !item.employeeVisible;
  }
}

export function buildEmployeeFileFacetHref(
  baseHref: string,
  facet: EmployeeFileFacet,
): string {
  if (facet === "all") {
    return baseHref;
  }
  return `${baseHref}?facet=${facet}`;
}
