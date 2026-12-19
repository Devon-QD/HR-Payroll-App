import { NotificationSeverity, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import {
  announcementPlainText,
  escapeHtml,
  renderAnnouncementMarkdown,
} from "@/src/modules/communication/announcements/lib/announcement-markdown";
import {
  announcementDeleteRefusal,
  type AudienceKind,
  dueAutoReminder,
  hasAcknowledged,
  nextAckBaseline,
} from "@/src/modules/communication/announcements/lib/announcement-rules";
import { resolveAnnouncementAudience } from "@/src/modules/communication/announcements/services/announcement-audience";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { formatDisplayDate } from "@/src/lib/format";

export const ANNOUNCEMENT_MODULE_KEY = "announcements";
export const ANNOUNCEMENT_ENTITY = "Announcement";

export type AnnouncementDraftInput = {
  title: string;
  body: string;
  audienceKind: AudienceKind;
  audienceIds: string[];
  requiresAcknowledgement: boolean;
  acknowledgeBy: Date | null;
  pinned: boolean;
};

type Actor = { userId: string; organizationId: string; audit?: AuditRequestMetadata };

export type ServiceResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

function announcementUrl(id: string) {
  return `/announcements/${id}`;
}

function versionData(input: AnnouncementDraftInput) {
  return {
    title: input.title,
    body: input.body,
    audienceKind: input.audienceKind,
    audienceIds: input.audienceKind === "ALL" ? [] : input.audienceIds,
    requiresAcknowledgement: input.requiresAcknowledgement,
    acknowledgeBy: input.requiresAcknowledgement ? input.acknowledgeBy : null,
    pinned: input.pinned,
  };
}

export async function createAnnouncement(
  actor: Actor,
  input: AnnouncementDraftInput,
): Promise<ServiceResult<{ id: string }>> {
  const created = await prisma.$transaction(async (tx) => {
    const announcement = await tx.announcement.create({
      data: {
        organizationId: actor.organizationId,
        title: input.title,
        status: "DRAFT",
        currentVersion: 1,
        createdByUserId: actor.userId,
        updatedByUserId: actor.userId,
        ...versionSettingsForAnnouncement(input),
        versions: {
          create: { version: 1, createdByUserId: actor.userId, ...versionData(input) },
        },
      },
      select: { id: true },
    });
    await recordAuditEvent(tx, {
      ...actor.audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: ANNOUNCEMENT_MODULE_KEY,
      action: "CREATE",
      entityType: ANNOUNCEMENT_ENTITY,
      entityId: announcement.id,
      description: `Announcement draft created: ${input.title}`,
      newValues: { title: input.title, version: 1, audienceKind: input.audienceKind },
    });
    return announcement;
  });
  return { ok: true, data: created };
}

/** Settings shown on a never-published announcement row (drafts list). */
function versionSettingsForAnnouncement(input: AnnouncementDraftInput) {
  const v = versionData(input);
  return {
    audienceKind: v.audienceKind,
    audienceIds: v.audienceIds,
    requiresAcknowledgement: v.requiresAcknowledgement,
    acknowledgeBy: v.acknowledgeBy,
    pinned: v.pinned,
  };
}

/**
 * Save edits. Published versions are never changed: editing a published
 * announcement opens a new draft version (current + 1) that employees do
 * not see until it is published.
 */
export async function saveAnnouncementDraft(
  actor: Actor,
  announcementId: string,
  input: AnnouncementDraftInput,
): Promise<ServiceResult<{ version: number; createdNewVersion: boolean }>> {
  return prisma.$transaction(async (tx) => {
    const announcement = await tx.announcement.findFirst({
      where: { id: announcementId, organizationId: actor.organizationId },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
    });
    if (!announcement) return { ok: false, error: "We couldn't find this announcement. It may have been deleted — refresh the page." };
    if (announcement.status === "ARCHIVED") return { ok: false, error: "Archived announcements cannot be edited." };
    const latest = announcement.versions[0];
    if (!latest) return { ok: false, error: "Announcement has no versions." };

    let version = latest.version;
    let createdNewVersion = false;
    if (latest.publishedAt) {
      version = latest.version + 1;
      createdNewVersion = true;
      await tx.announcementVersion.create({
        data: { announcementId, version, createdByUserId: actor.userId, ...versionData(input) },
      });
      await tx.announcement.update({
        where: { id: announcementId },
        data: { currentVersion: version, updatedByUserId: actor.userId },
      });
    } else {
      await tx.announcementVersion.update({
        where: { id: latest.id },
        data: versionData(input),
      });
      await tx.announcement.update({
        where: { id: announcementId },
        data: {
          updatedByUserId: actor.userId,
          // Never-published announcements show their draft settings.
          ...(announcement.publishedVersion == null
            ? { title: input.title, ...versionSettingsForAnnouncement(input) }
            : {}),
        },
      });
    }

    await recordAuditEvent(tx, {
      ...actor.audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: ANNOUNCEMENT_MODULE_KEY,
      action: "EDIT",
      entityType: ANNOUNCEMENT_ENTITY,
      entityId: announcementId,
      description: createdNewVersion
        ? `Announcement edited after publishing: draft version ${version} created`
        : `Announcement draft version ${version} saved`,
      oldValues: { title: latest.title, version: latest.version },
      newValues: { title: input.title, version, audienceKind: input.audienceKind },
    });
    return { ok: true, data: { version, createdNewVersion } };
  });
}

/**
 * Publish the newest version now, or schedule the first publication.
 * Snapshots the audience (Board always excluded), sets the acknowledgement
 * baseline (raised by a material change) and notifies recipients.
 */
export async function publishAnnouncement(
  actor: Actor,
  announcementId: string,
  options: { materialChange: boolean; publishAt: Date | null },
  now = new Date(),
): Promise<ServiceResult<{ status: "PUBLISHED" | "SCHEDULED"; version: number; recipients: number }>> {
  const announcement = await prisma.announcement.findFirst({
    where: { id: announcementId, organizationId: actor.organizationId },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });
  if (!announcement) return { ok: false, error: "We couldn't find this announcement. It may have been deleted — refresh the page." };
  if (announcement.status === "ARCHIVED") return { ok: false, error: "Archived announcements cannot be published." };
  const draft = announcement.versions[0];
  if (!draft || draft.publishedAt) return { ok: false, error: "There are no unpublished changes to publish." };
  if (!draft.title.trim() || !draft.body.trim()) return { ok: false, error: "Add a title and a message before publishing." };
  if (draft.audienceKind !== "ALL" && draft.audienceIds.length === 0) {
    return { ok: false, error: "Choose at least one department, location or role." };
  }
  if (draft.requiresAcknowledgement && draft.acknowledgeBy && draft.acknowledgeBy.getTime() < startOfUtcDay(now).getTime()) {
    return { ok: false, error: "The acknowledge-by date is in the past." };
  }

  const audience = await resolveAnnouncementAudience({
    organizationId: actor.organizationId,
    kind: draft.audienceKind,
    ids: draft.audienceIds,
  });
  if (audience.length === 0) return { ok: false, error: "Nobody is in this audience (Board members are always excluded)." };

  // Scheduling applies to the first publication only.
  if (options.publishAt && options.publishAt.getTime() > now.getTime()) {
    if (announcement.publishedVersion != null) {
      return { ok: false, error: "Changes to a published announcement are published straight away." };
    }
    await prisma.$transaction(async (tx) => {
      await tx.announcement.update({
        where: { id: announcementId },
        data: { status: "SCHEDULED", publishAt: options.publishAt, updatedByUserId: actor.userId },
      });
      await recordAuditEvent(tx, {
        ...actor.audit,
        userId: actor.userId,
        organizationId: actor.organizationId,
        moduleKey: ANNOUNCEMENT_MODULE_KEY,
        action: "SCHEDULE",
        entityType: ANNOUNCEMENT_ENTITY,
        entityId: announcementId,
        description: `Announcement scheduled for ${options.publishAt!.toISOString()}`,
        newValues: { version: draft.version, publishAt: options.publishAt!.toISOString(), recipients: audience.length },
      });
    });
    return { ok: true, data: { status: "SCHEDULED", version: draft.version, recipients: audience.length } };
  }

  return publishVersionNow({
    actor,
    announcementId,
    materialChange: options.materialChange,
    audienceUserIds: audience.map((a) => ({ userId: a.userId, employeeId: a.employeeId })),
    now,
  });
}

function startOfUtcDay(value: Date) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

async function publishVersionNow(input: {
  actor: Actor;
  announcementId: string;
  materialChange: boolean;
  audienceUserIds: { userId: string; employeeId: string | null }[];
  now: Date;
}): Promise<ServiceResult<{ status: "PUBLISHED"; version: number; recipients: number }>> {
  const { actor, announcementId, now } = input;

  const outcome = await prisma.$transaction(async (tx) => {
    const announcement = await tx.announcement.findUniqueOrThrow({
      where: { id: announcementId },
      include: { versions: { orderBy: { version: "desc" }, take: 1 } },
    });
    const draft = announcement.versions[0]!;
    // Claim the version (guards a double click / the job racing a user).
    const claimed = await tx.announcementVersion.updateMany({
      where: { id: draft.id, publishedAt: null },
      data: {
        publishedAt: now,
        publishedByUserId: actor.userId,
        materialChange: announcement.publishedVersion == null ? false : input.materialChange,
      },
    });
    if (claimed.count === 0) return null;

    const firstPublish = announcement.publishedVersion == null;
    const materialChange = !firstPublish && input.materialChange;
    const baseline = nextAckBaseline({
      previousBaseline: announcement.ackBaselineVersion,
      publishingVersion: draft.version,
      materialChange,
      requiresAcknowledgement: draft.requiresAcknowledgement,
    });

    await tx.announcement.update({
      where: { id: announcementId },
      data: {
        title: draft.title,
        status: "PUBLISHED",
        audienceKind: draft.audienceKind,
        audienceIds: draft.audienceIds,
        requiresAcknowledgement: draft.requiresAcknowledgement,
        acknowledgeBy: draft.acknowledgeBy,
        pinned: draft.pinned,
        publishedVersion: draft.version,
        currentVersion: draft.version,
        ackBaselineVersion: baseline,
        publishedAt: announcement.publishedAt ?? now,
        publishAt: null,
        updatedByUserId: actor.userId,
      },
    });

    // Audience snapshot: add newcomers, re-include returners, mark leavers.
    const existing = await tx.announcementRecipient.findMany({
      where: { announcementId },
      select: { userId: true, removedAt: true },
    });
    const existingIds = new Map(existing.map((r) => [r.userId, r.removedAt]));
    const audienceIds = new Set(input.audienceUserIds.map((a) => a.userId));
    const newcomers = input.audienceUserIds.filter((a) => !existingIds.has(a.userId));
    if (newcomers.length > 0) {
      await tx.announcementRecipient.createMany({
        data: newcomers.map((a) => ({ announcementId, userId: a.userId, employeeId: a.employeeId, addedAt: now })),
        skipDuplicates: true,
      });
    }
    const returning = existing.filter((r) => r.removedAt && audienceIds.has(r.userId)).map((r) => r.userId);
    if (returning.length > 0) {
      await tx.announcementRecipient.updateMany({
        where: { announcementId, userId: { in: returning } },
        data: { removedAt: null },
      });
    }
    const leaving = existing.filter((r) => !r.removedAt && !audienceIds.has(r.userId)).map((r) => r.userId);
    if (leaving.length > 0) {
      await tx.announcementRecipient.updateMany({
        where: { announcementId, userId: { in: leaving } },
        data: { removedAt: now },
      });
    }

    await recordAuditEvent(tx, {
      ...actor.audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: ANNOUNCEMENT_MODULE_KEY,
      action: "PUBLISH",
      entityType: ANNOUNCEMENT_ENTITY,
      entityId: announcementId,
      description: firstPublish
        ? `Announcement published: ${draft.title} (version ${draft.version})`
        : `Announcement version ${draft.version} published${materialChange ? " (material change: acknowledge again)" : ""}`,
      oldValues: firstPublish ? null : { version: announcement.publishedVersion, ackBaselineVersion: announcement.ackBaselineVersion },
      newValues: {
        version: draft.version,
        materialChange,
        ackBaselineVersion: baseline,
        recipients: audienceIds.size,
        added: newcomers.length + returning.length,
        removed: leaving.length,
      },
    });

    return {
      version: draft.version,
      title: draft.title,
      body: draft.body,
      firstPublish,
      materialChange,
      requiresAck: draft.requiresAcknowledgement,
      acknowledgeBy: draft.acknowledgeBy,
      notifyUserIds:
        firstPublish || (materialChange && draft.requiresAcknowledgement)
          ? [...audienceIds]
          : [...newcomers.map((n) => n.userId), ...returning],
    };
  });

  if (!outcome) return { ok: false, error: "This version was already published." };

  // Notifications after commit; a failure here never undoes the publication.
  try {
    if (outcome.notifyUserIds.length > 0) {
      const ackLine = outcome.requiresAck
        ? outcome.acknowledgeBy
          ? ` Please acknowledge by ${formatDisplayDate(outcome.acknowledgeBy.toISOString().slice(0, 10))}.`
          : " Please acknowledge it."
        : "";
      const title = outcome.firstPublish
        ? `Announcement: ${outcome.title}`
        : outcome.materialChange
          ? `Updated announcement: ${outcome.title}`
          : `Announcement: ${outcome.title}`;
      const excerpt = announcementPlainText(outcome.body, 240);
      await notifyWithPreferences({
        type: "announcements",
        userIds: outcome.notifyUserIds,
        title,
        message: `${excerpt}${ackLine}`,
        actionUrl: announcementUrl(announcementId),
        relatedType: ANNOUNCEMENT_ENTITY,
        relatedId: announcementId,
        severity: outcome.requiresAck ? NotificationSeverity.WARNING : NotificationSeverity.INFORMATION,
        email: {
          subject: title,
          textBody: `${excerpt}${ackLine}`,
          bodyHtml: `${renderAnnouncementMarkdown(outcome.body)}${ackLine ? `<p><strong>${escapeHtml(ackLine.trim())}</strong></p>` : ""}`,
          actionLabel: outcome.requiresAck ? "Read and acknowledge" : "Read announcement",
        },
      });
    }
  } catch (error) {
    console.error("[announcements] notification after publish failed:", error);
  }

  return {
    ok: true,
    data: { status: "PUBLISHED", version: outcome.version, recipients: outcome.notifyUserIds.length },
  };
}

export async function archiveAnnouncement(actor: Actor, announcementId: string): Promise<ServiceResult> {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.announcement.updateMany({
      where: { id: announcementId, organizationId: actor.organizationId, status: { not: "ARCHIVED" } },
      data: { status: "ARCHIVED", archivedAt: new Date(), pinned: false, updatedByUserId: actor.userId },
    });
    if (updated.count === 0) return { ok: false as const, error: "Announcement not found or already archived." };
    await recordAuditEvent(tx, {
      ...actor.audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: ANNOUNCEMENT_MODULE_KEY,
      action: "ARCHIVE",
      entityType: ANNOUNCEMENT_ENTITY,
      entityId: announcementId,
      description: "Announcement archived",
    });
    return { ok: true as const, data: undefined };
  });
}

/**
 * Delete permanently. Versions, recipients, acknowledgements, attachments
 * and reminders go with it (ON DELETE CASCADE); the bell notifications that
 * pointed at it are removed too, so nobody is left with a dead link. A
 * metadata-only audit event (title, status, counts; never the body) records
 * what was deleted, by whom and when.
 */
export async function deleteAnnouncement(
  actor: Actor,
  input: { announcementId: string; canPublish: boolean; confirmTitle: string },
): Promise<ServiceResult<{ title: string; wasPublished: boolean; recipients: number; acknowledgements: number }>> {
  return prisma.$transaction(async (tx) => {
    const announcement = await tx.announcement.findFirst({
      where: { id: input.announcementId, organizationId: actor.organizationId },
      select: {
        id: true,
        title: true,
        status: true,
        publishedVersion: true,
        _count: { select: { recipients: true, acknowledgements: true } },
      },
    });
    if (!announcement) return { ok: false as const, error: "We couldn't find this announcement. It may have been deleted — refresh the page." };
    const wasPublished = announcement.publishedVersion != null;
    const refusal = announcementDeleteRefusal({
      wasPublished,
      canPublish: input.canPublish,
      title: announcement.title,
      confirmTitle: input.confirmTitle,
    });
    if (refusal) return { ok: false as const, error: refusal };

    const notifications = await tx.notification.deleteMany({
      where: { relatedType: ANNOUNCEMENT_ENTITY, relatedId: announcement.id },
    });
    await tx.announcement.delete({ where: { id: announcement.id } });
    await recordAuditEvent(tx, {
      ...actor.audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: ANNOUNCEMENT_MODULE_KEY,
      action: "DELETE",
      entityType: ANNOUNCEMENT_ENTITY,
      entityId: announcement.id,
      description: `Announcement deleted permanently: ${announcement.title}`,
      oldValues: {
        title: announcement.title,
        status: announcement.status,
        publishedVersion: announcement.publishedVersion,
        recipients: announcement._count.recipients,
        acknowledgements: announcement._count.acknowledgements,
        notificationsRemoved: notifications.count,
      },
    });
    return {
      ok: true as const,
      data: {
        title: announcement.title,
        wasPublished,
        recipients: announcement._count.recipients,
        acknowledgements: announcement._count.acknowledgements,
      },
    };
  });
}

/** Employee: "I have read and understood" (the version they can see). */
export async function acknowledgeAnnouncement(
  actor: Actor,
  announcementId: string,
): Promise<ServiceResult<{ version: number; already: boolean }>> {
  const announcement = await prisma.announcement.findFirst({
    where: {
      id: announcementId,
      organizationId: actor.organizationId,
      status: "PUBLISHED",
      recipients: { some: { userId: actor.userId, removedAt: null } },
    },
    select: { id: true, title: true, requiresAcknowledgement: true, publishedVersion: true, ackBaselineVersion: true },
  });
  if (!announcement || announcement.publishedVersion == null) return { ok: false, error: "We couldn't find this announcement. It may have been deleted — refresh the page." };
  if (!announcement.requiresAcknowledgement) return { ok: false, error: "This announcement does not need acknowledging." };

  const version = announcement.publishedVersion;
  return prisma.$transaction(async (tx) => {
    const existing = await tx.announcementAcknowledgement.findUnique({
      where: { announcementId_version_userId: { announcementId, version, userId: actor.userId } },
    });
    if (existing) return { ok: true as const, data: { version, already: true } };
    await tx.announcementAcknowledgement.create({
      data: { announcementId, version, userId: actor.userId },
    });
    await tx.announcementRecipient.updateMany({
      where: { announcementId, userId: actor.userId, firstOpenedAt: null },
      data: { firstOpenedAt: new Date() },
    });
    await recordAuditEvent(tx, {
      ...actor.audit,
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: ANNOUNCEMENT_MODULE_KEY,
      action: "ACKNOWLEDGE",
      entityType: ANNOUNCEMENT_ENTITY,
      entityId: announcementId,
      description: `Announcement acknowledged (version ${version}): ${announcement.title}`,
      newValues: { version },
    });
    return { ok: true as const, data: { version, already: false } };
  });
}

/** Records that a recipient opened the announcement (tracking only). */
export async function markAnnouncementOpened(userId: string, announcementId: string): Promise<void> {
  const now = new Date();
  await prisma.announcementRecipient.updateMany({
    where: { announcementId, userId, firstOpenedAt: null },
    data: { firstOpenedAt: now },
  });
  await prisma.announcementRecipient.updateMany({
    where: { announcementId, userId },
    data: { lastOpenedAt: now },
  });
}

/** Active recipients who have not acknowledged the current baseline. */
export async function pendingAcknowledgers(announcementId: string): Promise<string[]> {
  const announcement = await prisma.announcement.findUnique({
    where: { id: announcementId },
    select: {
      ackBaselineVersion: true,
      recipients: { where: { removedAt: null }, select: { userId: true } },
      acknowledgements: { select: { userId: true, version: true } },
    },
  });
  if (!announcement) return [];
  const versionsByUser = new Map<string, number[]>();
  for (const ack of announcement.acknowledgements) {
    versionsByUser.set(ack.userId, [...(versionsByUser.get(ack.userId) ?? []), ack.version]);
  }
  return announcement.recipients
    .map((r) => r.userId)
    .filter((id) => !hasAcknowledged(versionsByUser.get(id) ?? [], announcement.ackBaselineVersion));
}

export async function sendAnnouncementReminder(input: {
  announcementId: string;
  kind: "DAY_3" | "DAY_1" | "MANUAL";
  actor: Actor | null;
  organizationId: string;
}): Promise<ServiceResult<{ reminded: number }>> {
  const announcement = await prisma.announcement.findFirst({
    where: { id: input.announcementId, organizationId: input.organizationId, status: "PUBLISHED", requiresAcknowledgement: true },
    select: { id: true, title: true, acknowledgeBy: true, publishedVersion: true },
  });
  if (!announcement || announcement.publishedVersion == null) {
    return { ok: false, error: "Only published announcements that need acknowledging can be reminded." };
  }
  const pending = await pendingAcknowledgers(announcement.id);
  if (pending.length === 0) return { ok: false, error: "Everyone has acknowledged." };

  const deadline = announcement.acknowledgeBy
    ? ` by ${formatDisplayDate(announcement.acknowledgeBy.toISOString().slice(0, 10))}`
    : "";
  const title = `Reminder: please acknowledge “${announcement.title}”`;
  await notifyWithPreferences({
    type: "announcements",
    userIds: pending,
    title,
    message: `Please read the announcement and confirm “I have read and understood”${deadline}.`,
    actionUrl: announcementUrl(announcement.id),
    relatedType: ANNOUNCEMENT_ENTITY,
    relatedId: announcement.id,
    severity: NotificationSeverity.WARNING,
    email: {
      subject: title,
      textBody: `Please read the announcement “${announcement.title}” and acknowledge it${deadline}.`,
      bodyHtml: `<p>Please read the announcement <strong>${escapeHtml(announcement.title)}</strong> and acknowledge it${escapeHtml(deadline)}.</p>`,
      actionLabel: "Read and acknowledge",
    },
  });

  await prisma.$transaction(async (tx) => {
    await tx.announcementReminder.create({
      data: {
        announcementId: announcement.id,
        version: announcement.publishedVersion!,
        kind: input.kind,
        recipientCount: pending.length,
        sentByUserId: input.actor?.userId ?? null,
      },
    });
    await recordAuditEvent(tx, {
      ...input.actor?.audit,
      userId: input.actor?.userId ?? null,
      organizationId: input.organizationId,
      moduleKey: ANNOUNCEMENT_MODULE_KEY,
      action: "REMIND",
      entityType: ANNOUNCEMENT_ENTITY,
      entityId: announcement.id,
      description: `Acknowledgement reminder (${input.kind === "MANUAL" ? "sent by hand" : input.kind === "DAY_3" ? "3 days before" : "1 day before"}) to ${pending.length}`,
      newValues: { kind: input.kind, recipients: pending.length, version: announcement.publishedVersion },
    });
  });
  return { ok: true, data: { reminded: pending.length } };
}

/**
 * Background job: publish scheduled announcements that are due, then send
 * the day-3 / day-1 acknowledgement reminders (once each per version).
 */
export async function runAnnouncementJobs(now = new Date()) {
  const result = { published: 0, reminders: 0, failed: 0 };

  const due = await prisma.announcement.findMany({
    where: { status: "SCHEDULED", publishAt: { lte: now } },
    select: { id: true, organizationId: true, updatedByUserId: true, createdByUserId: true },
  });
  for (const a of due) {
    try {
      const outcome = await publishAnnouncement(
        { userId: a.updatedByUserId ?? a.createdByUserId ?? "", organizationId: a.organizationId },
        a.id,
        { materialChange: false, publishAt: null },
        now,
      );
      if (outcome.ok) result.published += 1;
      else result.failed += 1;
    } catch (error) {
      result.failed += 1;
      console.error("[announcements] scheduled publish failed:", a.id, error);
    }
  }

  const awaiting = await prisma.announcement.findMany({
    where: { status: "PUBLISHED", requiresAcknowledgement: true, acknowledgeBy: { not: null } },
    select: {
      id: true,
      organizationId: true,
      acknowledgeBy: true,
      publishedVersion: true,
      reminders: { select: { kind: true, version: true } },
    },
  });
  for (const a of awaiting) {
    const kind = dueAutoReminder({
      acknowledgeBy: a.acknowledgeBy,
      asOf: now,
      alreadySent: a.reminders.filter((r) => r.version === a.publishedVersion).map((r) => r.kind),
    });
    if (!kind) continue;
    try {
      const sent = await sendAnnouncementReminder({ announcementId: a.id, kind, actor: null, organizationId: a.organizationId });
      if (sent.ok) result.reminders += 1;
      else {
        // Nobody left to remind: record it so the day is not retried.
        await prisma.announcementReminder.create({
          data: { announcementId: a.id, version: a.publishedVersion ?? 0, kind, recipientCount: 0 },
        });
      }
    } catch (error) {
      result.failed += 1;
      console.error("[announcements] reminder failed:", a.id, error);
    }
  }
  return result;
}

export type AnnouncementForTx = Prisma.AnnouncementGetPayload<{ include: { versions: true } }>;
