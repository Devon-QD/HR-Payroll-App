import { prisma } from "@/lib/prisma";
import { requestCache } from "@/src/lib/request-memo";
import { renderAnnouncementMarkdown, announcementPlainText } from "@/src/modules/communication/announcements/lib/announcement-markdown";
import {
  type AnnouncementStatusValue,
  type AudienceKind,
  hasAcknowledged,
} from "@/src/modules/communication/announcements/lib/announcement-rules";

function dateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function ackVersionsByUser(acks: { userId: string; version: number }[]) {
  const map = new Map<string, number[]>();
  for (const a of acks) map.set(a.userId, [...(map.get(a.userId) ?? []), a.version]);
  return map;
}

export type AnnouncementListRow = {
  id: string;
  title: string;
  status: AnnouncementStatusValue;
  pinned: boolean;
  audienceKind: AudienceKind;
  audienceCount: number;
  requiresAcknowledgement: boolean;
  acknowledgeBy: string | null;
  acknowledged: number;
  currentVersion: number;
  publishedVersion: number | null;
  publishedAt: string | null;
  publishAt: string | null;
  updatedAt: string;
};

/** Authoring list (announcements.manage). */
export async function listAnnouncementsForManager(organizationId: string): Promise<AnnouncementListRow[]> {
  const rows = await prisma.announcement.findMany({
    where: { organizationId },
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    select: {
      id: true,
      title: true,
      status: true,
      pinned: true,
      audienceKind: true,
      requiresAcknowledgement: true,
      acknowledgeBy: true,
      ackBaselineVersion: true,
      currentVersion: true,
      publishedVersion: true,
      publishedAt: true,
      publishAt: true,
      updatedAt: true,
      recipients: { where: { removedAt: null }, select: { userId: true } },
      acknowledgements: { select: { userId: true, version: true } },
    },
  });
  return rows.map((r) => {
    const acks = ackVersionsByUser(r.acknowledgements);
    return {
      id: r.id,
      title: r.title,
      status: r.status,
      pinned: r.pinned,
      audienceKind: r.audienceKind,
      audienceCount: r.recipients.length,
      requiresAcknowledgement: r.requiresAcknowledgement,
      acknowledgeBy: dateOnly(r.acknowledgeBy),
      acknowledged: r.requiresAcknowledgement
        ? r.recipients.filter((x) => hasAcknowledged(acks.get(x.userId) ?? [], r.ackBaselineVersion)).length
        : 0,
      currentVersion: r.currentVersion,
      publishedVersion: r.publishedVersion,
      publishedAt: r.publishedAt?.toISOString() ?? null,
      publishAt: r.publishAt?.toISOString() ?? null,
      updatedAt: r.updatedAt.toISOString(),
    };
  });
}

export type ReaderAnnouncement = {
  id: string;
  title: string;
  bodyHtml: string;
  excerpt: string;
  version: number;
  publishedAt: string;
  pinned: boolean;
  requiresAcknowledgement: boolean;
  acknowledgeBy: string | null;
  acknowledged: boolean;
  /** Acknowledged an earlier version; a material change asks again. */
  reacknowledge: boolean;
  authorName: string | null;
  attachments: { id: string; fileName: string; mimeType: string; fileSize: number }[];
};

/** Announcements this user can read (active recipient of a published one). */
export const listAnnouncementsForReader = requestCache(loadAnnouncementsForReader);

async function loadAnnouncementsForReader(userId: string, organizationId: string): Promise<ReaderAnnouncement[]> {
  const rows = await prisma.announcement.findMany({
    where: {
      organizationId,
      status: "PUBLISHED",
      recipients: { some: { userId, removedAt: null } },
    },
    orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }],
    take: 100,
    include: {
      versions: { where: { publishedAt: { not: null } }, orderBy: { version: "desc" }, take: 1 },
      acknowledgements: { where: { userId }, select: { userId: true, version: true } },
      attachments: { where: { removedAt: null }, orderBy: { createdAt: "asc" } },
    },
  });
  const authorIds = [...new Set(rows.map((r) => r.versions[0]?.publishedByUserId).filter((x): x is string => Boolean(x)))];
  const authors = await prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, firstName: true, lastName: true } });
  const nameOf = (id: string | null | undefined) => {
    const a = authors.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : null;
  };

  return rows.flatMap((r) => {
    const v = r.versions[0];
    if (!v) return [];
    const versions = r.acknowledgements.map((a) => a.version);
    const acknowledged = r.requiresAcknowledgement && hasAcknowledged(versions, r.ackBaselineVersion);
    return [
      {
        id: r.id,
        title: v.title,
        bodyHtml: renderAnnouncementMarkdown(v.body),
        excerpt: announcementPlainText(v.body, 180),
        version: v.version,
        publishedAt: (v.publishedAt ?? r.publishedAt ?? r.updatedAt).toISOString(),
        pinned: r.pinned,
        requiresAcknowledgement: r.requiresAcknowledgement,
        acknowledgeBy: dateOnly(r.acknowledgeBy),
        acknowledged,
        reacknowledge: r.requiresAcknowledgement && !acknowledged && versions.length > 0,
        authorName: nameOf(v.publishedByUserId),
        attachments: r.attachments.map((a) => ({ id: a.id, fileName: a.fileName, mimeType: a.mimeType, fileSize: a.fileSize })),
      },
    ];
  });
}

export type RecipientTrackingRow = {
  userId: string;
  name: string;
  department: string | null;
  opened: boolean;
  acknowledgedAt: string | null;
  acknowledgedVersion: number | null;
  acknowledged: boolean;
};

export type ManagerAnnouncement = {
  id: string;
  status: AnnouncementStatusValue;
  currentVersion: number;
  publishedVersion: number | null;
  ackBaselineVersion: number | null;
  /** Whether the published version asks for acknowledgement. */
  liveRequiresAcknowledgement: boolean;
  publishedAt: string | null;
  publishAt: string | null;
  archivedAt: string | null;
  updatedAt: string;
  updatedByName: string | null;
  /** The newest version (the one the editor edits). */
  draft: {
    version: number;
    title: string;
    body: string;
    published: boolean;
    audienceKind: AudienceKind;
    audienceIds: string[];
    requiresAcknowledgement: boolean;
    acknowledgeBy: string | null;
    pinned: boolean;
  };
  /** What employees see now. */
  live: { version: number; title: string; bodyHtml: string; excerpt: string } | null;
  versions: { version: number; publishedAt: string | null; materialChange: boolean; publishedByName: string | null }[];
  attachments: { id: string; fileName: string; mimeType: string; fileSize: number; createdAt: string }[];
  tracking: {
    total: number;
    acknowledged: number;
    opened: number;
    rows: RecipientTrackingRow[];
  };
  reminders: { kind: string; version: number; sentAt: string; recipientCount: number }[];
};

export async function getAnnouncementForManager(id: string, organizationId: string): Promise<ManagerAnnouncement | null> {
  const a = await prisma.announcement.findFirst({
    where: { id, organizationId },
    include: {
      versions: { orderBy: { version: "desc" } },
      attachments: { where: { removedAt: null }, orderBy: { createdAt: "asc" } },
      recipients: { where: { removedAt: null } },
      acknowledgements: true,
      reminders: { orderBy: { sentAt: "desc" }, take: 20 },
    },
  });
  if (!a) return null;
  const draft = a.versions[0]!;
  const live = a.publishedVersion != null ? a.versions.find((v) => v.version === a.publishedVersion) : undefined;

  const userIds = [
    ...new Set([
      ...a.recipients.map((r) => r.userId),
      ...a.versions.map((v) => v.publishedByUserId).filter((x): x is string => Boolean(x)),
      ...(a.updatedByUserId ? [a.updatedByUserId] : []),
    ]),
  ];
  // board-allowed: names for recipient/author ids already chosen (audience excludes Board)
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, firstName: true, lastName: true, employee: { select: { department: { select: { name: true } } } } },
  });
  const userOf = new Map(users.map((u) => [u.id, u]));
  const nameOf = (uid: string | null | undefined) => {
    const u = uid ? userOf.get(uid) : undefined;
    return u ? `${u.firstName} ${u.lastName}` : null;
  };

  const acks = ackVersionsByUser(a.acknowledgements);
  const rows: RecipientTrackingRow[] = a.recipients
    .map((r) => {
      const versions = acks.get(r.userId) ?? [];
      const latestAck = a.acknowledgements
        .filter((x) => x.userId === r.userId)
        .sort((x, y) => y.version - x.version)[0];
      return {
        userId: r.userId,
        name: nameOf(r.userId) ?? "Unknown user",
        department: userOf.get(r.userId)?.employee?.department?.name ?? null,
        opened: Boolean(r.firstOpenedAt),
        acknowledgedAt: latestAck?.acknowledgedAt.toISOString() ?? null,
        acknowledgedVersion: latestAck?.version ?? null,
        acknowledged: a.requiresAcknowledgement && hasAcknowledged(versions, a.ackBaselineVersion),
      };
    })
    .sort((x, y) => Number(x.acknowledged) - Number(y.acknowledged) || x.name.localeCompare(y.name));

  return {
    id: a.id,
    status: a.status,
    currentVersion: a.currentVersion,
    publishedVersion: a.publishedVersion,
    ackBaselineVersion: a.ackBaselineVersion,
    liveRequiresAcknowledgement: a.requiresAcknowledgement,
    publishedAt: a.publishedAt?.toISOString() ?? null,
    publishAt: a.publishAt?.toISOString() ?? null,
    archivedAt: a.archivedAt?.toISOString() ?? null,
    updatedAt: a.updatedAt.toISOString(),
    updatedByName: nameOf(a.updatedByUserId),
    draft: {
      version: draft.version,
      title: draft.title,
      body: draft.body,
      published: Boolean(draft.publishedAt),
      audienceKind: draft.audienceKind,
      audienceIds: draft.audienceIds,
      requiresAcknowledgement: draft.requiresAcknowledgement,
      acknowledgeBy: dateOnly(draft.acknowledgeBy),
      pinned: draft.pinned,
    },
    live: live
      ? { version: live.version, title: live.title, bodyHtml: renderAnnouncementMarkdown(live.body), excerpt: announcementPlainText(live.body, 180) }
      : null,
    versions: a.versions.map((v) => ({
      version: v.version,
      publishedAt: v.publishedAt?.toISOString() ?? null,
      materialChange: v.materialChange,
      publishedByName: nameOf(v.publishedByUserId),
    })),
    attachments: a.attachments.map((x) => ({
      id: x.id,
      fileName: x.fileName,
      mimeType: x.mimeType,
      fileSize: x.fileSize,
      createdAt: x.createdAt.toISOString(),
    })),
    tracking: {
      total: rows.length,
      acknowledged: rows.filter((r) => r.acknowledged).length,
      opened: rows.filter((r) => r.opened).length,
      rows,
    },
    reminders: a.reminders.map((r) => ({ kind: r.kind, version: r.version, sentAt: r.sentAt.toISOString(), recipientCount: r.recipientCount })),
  };
}

/** Dashboard panel and banner: pinned and to-acknowledge announcements. */
export async function getAnnouncementHighlights(userId: string, organizationId: string) {
  const all = await listAnnouncementsForReader(userId, organizationId);
  const needsAck = all.filter((a) => a.requiresAcknowledgement && !a.acknowledged);
  return {
    needsAck,
    /** Panel: to-acknowledge first, then pinned, then the newest. */
    panel: [
      ...needsAck,
      ...all.filter((a) => !needsAck.includes(a) && a.pinned),
      ...all.filter((a) => !needsAck.includes(a) && !a.pinned),
    ].slice(0, 4),
  };
}
