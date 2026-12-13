/**
 * Pure announcement rules (no Prisma): audience eligibility, acknowledgement
 * status across versions, reminder days and status labels. Client-safe.
 */

export type AudienceKind = "ALL" | "DEPARTMENT" | "LOCATION" | "ROLE" | "POSITION";

/** Announcements have no position audience; policies do. */
export type AnnouncementKind = Exclude<AudienceKind, "POSITION">;

export const AUDIENCE_KIND_LABEL: Record<AudienceKind, string> = {
  ALL: "All staff",
  DEPARTMENT: "Departments",
  LOCATION: "Locations",
  ROLE: "Roles",
  POSITION: "Positions",
};

/** A signed-in account that could receive an announcement. */
export type AudienceCandidate = {
  userId: string;
  isActive: boolean;
  employeeId: string | null;
  /** Null when the account has no employee record (e.g. an admin login). */
  workforceCategory: string | null;
  employmentStatus: string | null;
  isArchived: boolean;
  departmentId: string | null;
  locationId: string | null;
  positionId?: string | null;
  roleIds: string[];
};

const ENDED_EMPLOYMENT = new Set(["TERMINATED", "RETIRED", "INACTIVE"]);

/**
 * Board members are payroll-only and are ALWAYS excluded from HR
 * communication, whatever the audience says. Former staff are excluded too.
 */
export function isCommunicationEligible(candidate: AudienceCandidate): boolean {
  if (!candidate.isActive) return false;
  if (candidate.workforceCategory === "BOARD") return false;
  if (candidate.employeeId) {
    if (candidate.isArchived) return false;
    if (candidate.employmentStatus && ENDED_EMPLOYMENT.has(candidate.employmentStatus)) return false;
  }
  return true;
}

export function matchesAudience(
  candidate: AudienceCandidate,
  kind: AudienceKind,
  ids: readonly string[],
): boolean {
  if (!isCommunicationEligible(candidate)) return false;
  const wanted = new Set(ids);
  switch (kind) {
    case "ALL":
      return true;
    case "DEPARTMENT":
      return candidate.departmentId != null && wanted.has(candidate.departmentId);
    case "LOCATION":
      return candidate.locationId != null && wanted.has(candidate.locationId);
    case "ROLE":
      return candidate.roleIds.some((id) => wanted.has(id));
    case "POSITION":
      return candidate.positionId != null && wanted.has(candidate.positionId);
  }
}

export function resolveAudience(
  candidates: readonly AudienceCandidate[],
  kind: AudienceKind,
  ids: readonly string[],
): AudienceCandidate[] {
  return candidates.filter((c) => matchesAudience(c, kind, ids));
}

/**
 * Acknowledgement against the baseline version: an acknowledgement of the
 * baseline or any later version counts. A material change raises the
 * baseline to the new version; a non-material edit keeps it.
 */
export function hasAcknowledged(
  acknowledgedVersions: readonly number[],
  baselineVersion: number | null,
): boolean {
  if (baselineVersion == null) return false;
  return acknowledgedVersions.some((v) => v >= baselineVersion);
}

export function nextAckBaseline(input: {
  previousBaseline: number | null;
  publishingVersion: number;
  materialChange: boolean;
  requiresAcknowledgement: boolean;
}): number | null {
  if (!input.requiresAcknowledgement) return input.previousBaseline;
  if (input.previousBaseline == null || input.materialChange) return input.publishingVersion;
  return input.previousBaseline;
}

/** Whole days from `asOf` (UTC date) to the deadline date. */
export function daysUntil(deadline: Date, asOf: Date): number {
  const a = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate());
  const b = Date.UTC(deadline.getUTCFullYear(), deadline.getUTCMonth(), deadline.getUTCDate());
  return Math.round((b - a) / 86_400_000);
}

export type AutoReminderKind = "DAY_3" | "DAY_1";

/**
 * Which automatic reminder is due today: 3 days before the deadline, then
 * 1 day before. Days missed (job not running) are caught up once, never
 * repeated: DAY_3 is skipped when DAY_1 is already due.
 */
export function dueAutoReminder(input: {
  acknowledgeBy: Date | null;
  asOf: Date;
  alreadySent: readonly string[];
}): AutoReminderKind | null {
  if (!input.acknowledgeBy) return null;
  const days = daysUntil(input.acknowledgeBy, input.asOf);
  if (days < 0) return null;
  if (days <= 1) return input.alreadySent.includes("DAY_1") ? null : "DAY_1";
  if (days <= 3) return input.alreadySent.includes("DAY_3") ? null : "DAY_3";
  return null;
}

export type AnnouncementStatusValue = "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";

export function announcementStatusLabel(input: {
  status: AnnouncementStatusValue;
  currentVersion: number;
  publishedVersion: number | null;
}): string {
  if (input.status === "PUBLISHED" && input.publishedVersion != null && input.currentVersion > input.publishedVersion) {
    return "Published · changes in draft";
  }
  switch (input.status) {
    case "DRAFT":
      return "Draft";
    case "SCHEDULED":
      return "Scheduled";
    case "PUBLISHED":
      return "Published";
    case "ARCHIVED":
      return "Archived";
  }
}

export function announcementStatusVariant(
  status: AnnouncementStatusValue,
): "success" | "warning" | "info" | "secondary" {
  switch (status) {
    case "PUBLISHED":
      return "success";
    case "SCHEDULED":
      return "info";
    case "DRAFT":
      return "warning";
    default:
      return "secondary";
  }
}

/** Attachments: PDF and images only (no virus scanning yet — authors only). */
export const ANNOUNCEMENT_ATTACHMENT_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]);
export const ANNOUNCEMENT_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const ANNOUNCEMENT_ATTACHMENTS_MAX = 5;

/** CSV cell, protected against spreadsheet formula injection. */
export function csvCell(value: string | number | null | undefined): string {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Deleting an announcement (owner decision 2 Dec 2026: mistakes, typos or
 * "don't announce this any more"). Never-published drafts and scheduled ones
 * delete freely for anyone who can manage announcements. Once something has
 * been published (including archived), deleting removes it and its
 * acknowledgements for everyone, so it needs the publish permission and the
 * exact title typed as confirmation.
 */
export function announcementDeleteRefusal(input: {
  wasPublished: boolean;
  canPublish: boolean;
  title: string;
  confirmTitle: string;
}): string | null {
  if (!input.wasPublished) return null;
  if (!input.canPublish) {
    return "Only someone who can publish announcements can delete one that was already published.";
  }
  if (input.confirmTitle.trim() !== input.title.trim()) {
    return "Type the announcement title exactly to confirm deleting it.";
  }
  return null;
}
