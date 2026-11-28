import type { CorrespondenceListItem } from "@/src/modules/hr/data/get-employee-correspondence";
import type { EmployeeFileChecklistView } from "@/src/modules/hr/data/get-employee-file-checklist";
import type {
  CredentialListItem,
  TrainingListItem,
} from "@/src/modules/hr/data/get-employee-file-extras";
import type { EmployeeFileUpdateRequestItem } from "@/src/modules/hr/data/get-employee-file-update-requests";
import { formatDisplayDate } from "@/src/lib/format";

export type EmployeeFileAttentionItem = {
  key: string;
  label: string;
  detail?: string;
  href: string;
};

export type EmployeeFileAttentionSummary = {
  items: EmployeeFileAttentionItem[];
  openRequestCount: number;
  missingCount: number;
  overdueAckCount: number;
  expiringCount: number;
  isQuiet: boolean;
  stripParts: string[];
};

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

/**
 * Build attention rows + frost strip copy for the HR employee file page.
 */
export function buildEmployeeFileAttention(input: {
  employeeId: string;
  checklist: EmployeeFileChecklistView | null;
  updateRequests: EmployeeFileUpdateRequestItem[];
  letters: CorrespondenceListItem[];
  credentials: CredentialListItem[];
  trainingRecords: TrainingListItem[];
  /** When true, include open update-request rows (HR manage only). */
  includeUpdateRequests?: boolean;
}): EmployeeFileAttentionSummary {
  const base = `/people/employees/${input.employeeId}/documents`;
  const items: EmployeeFileAttentionItem[] = [];

  const openRequests = input.includeUpdateRequests
    ? input.updateRequests.filter((request) => request.status === "OPEN")
    : [];
  for (const request of openRequests) {
    items.push({
      key: `request-${request.id}`,
      label: request.title,
      detail: "Open update request to review",
      href: `${base}#required`,
    });
  }

  const missingItems =
    input.checklist?.items.filter(
      (item) => item.required && item.status === "MISSING",
    ) ?? [];
  for (const item of missingItems) {
    items.push({
      key: `missing-${item.itemType}`,
      label: item.label,
      detail: "Missing from required pack",
      href: `${base}#required`,
    });
  }

  const overdueLetters = input.letters.filter((letter) => letter.isAckOverdue);
  for (const letter of overdueLetters) {
    items.push({
      key: `ack-${letter.id}`,
      label: letter.title,
      detail: "Acknowledgement overdue",
      href: `${base}/${letter.id}`,
    });
  }

  const expiringRecords = [
    ...input.credentials
      .filter(
        (item) =>
          item.expiryStatus === "EXPIRING" || item.expiryStatus === "EXPIRED",
      )
      .map((item) => ({
        id: item.id,
        label: item.name,
        detail: item.expiryDate
          ? item.expiryStatus === "EXPIRED"
            ? `Expired ${formatDisplayDate(item.expiryDate)}`
            : `Expires ${formatDisplayDate(item.expiryDate)}`
          : "Expired or expiring soon",
        href: `${base}#records`,
      })),
    ...input.trainingRecords
      .filter(
        (item) =>
          item.expiryStatus === "EXPIRING" || item.expiryStatus === "EXPIRED",
      )
      .map((item) => ({
        id: item.id,
        label: item.courseName,
        detail: item.expiryDate
          ? item.expiryStatus === "EXPIRED"
            ? `Expired ${formatDisplayDate(item.expiryDate)}`
            : `Expires ${formatDisplayDate(item.expiryDate)}`
          : "Expired or expiring soon",
        href: `${base}#records`,
      })),
    ...input.letters
      .filter((letter) => retentionExpiringSoon(letter.retentionUntil))
      .map((letter) => ({
        id: letter.id,
        label: letter.title,
        detail: letter.retentionUntil
          ? `Retention ends ${formatDisplayDate(letter.retentionUntil)}`
          : "Retention ending soon",
        href: `${base}/${letter.id}`,
      })),
  ];

  for (const record of expiringRecords) {
    items.push({
      key: `expiring-${record.id}`,
      label: record.label,
      detail: record.detail,
      href: record.href,
    });
  }

  const openRequestCount = openRequests.length;
  const missingCount = missingItems.length;
  const overdueAckCount = overdueLetters.length;
  const expiringCount = expiringRecords.length;

  const stripParts: string[] = [];
  if (openRequestCount > 0) {
    stripParts.push(
      `${openRequestCount} upload${openRequestCount === 1 ? "" : "s"} to review`,
    );
  }
  if (missingCount > 0) {
    stripParts.push(
      `${missingCount} required missing`,
    );
  }
  if (overdueAckCount > 0) {
    stripParts.push(
      `${overdueAckCount} overdue ack${overdueAckCount === 1 ? "" : "s"}`,
    );
  }
  if (expiringCount > 0) {
    stripParts.push(
      `${expiringCount} expiring`,
    );
  }

  return {
    items,
    openRequestCount,
    missingCount,
    overdueAckCount,
    expiringCount,
    isQuiet: items.length === 0,
    stripParts,
  };
}

export const EMPLOYEE_FILE_ATTENTION_PREVIEW_LIMIT = 5;
