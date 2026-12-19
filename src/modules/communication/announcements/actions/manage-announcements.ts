"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { withRequestMemo } from "@/src/lib/request-memo";
import { resolveStoredFileAbsolutePath, storeUploadedFile } from "@/src/lib/stored-file";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getCurrentUser, requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getAnnouncementHighlights } from "@/src/modules/communication/announcements/data/get-announcements";
import { resolveAnnouncementAudience } from "@/src/modules/communication/announcements/services/announcement-audience";
import {
  ANNOUNCEMENT_BODY_MAX_LENGTH,
  ANNOUNCEMENT_TITLE_MAX_LENGTH,
} from "@/src/modules/communication/announcements/lib/announcement-markdown";
import {
  ANNOUNCEMENT_ATTACHMENT_MAX_BYTES,
  ANNOUNCEMENT_ATTACHMENT_MIME_TYPES,
  ANNOUNCEMENT_ATTACHMENTS_MAX,
  type AnnouncementKind,
} from "@/src/modules/communication/announcements/lib/announcement-rules";
import {
  acknowledgeAnnouncement as acknowledgeService,
  ANNOUNCEMENT_ENTITY,
  ANNOUNCEMENT_MODULE_KEY,
  type AnnouncementDraftInput,
  archiveAnnouncement as archiveService,
  createAnnouncement,
  deleteAnnouncement as deleteService,
  markAnnouncementOpened,
  publishAnnouncement as publishService,
  saveAnnouncementDraft,
  sendAnnouncementReminder,
} from "@/src/modules/communication/announcements/services/announcement-service";

export type AnnouncementFormState = {
  status: "idle" | "error" | "success";
  message: string;
  id?: string;
};

const MANAGE = "announcements.manage";
const PUBLISH = "announcements.publish";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseDraft(formData: FormData): AnnouncementDraftInput | string {
  const title = text(formData, "title");
  const body = (formData.get("body") as string | null)?.replace(/\r\n?/g, "\n") ?? "";
  const kindRaw = text(formData, "audienceKind");
  const audienceKind: AnnouncementKind = (["ALL", "DEPARTMENT", "LOCATION", "ROLE"] as const).includes(kindRaw as AnnouncementKind)
    ? (kindRaw as AnnouncementKind)
    : "ALL";
  const audienceIds = [...new Set(formData.getAll("audienceIds").filter((v): v is string => typeof v === "string" && v.length > 0))];
  const requiresAcknowledgement = formData.get("requiresAcknowledgement") === "on";
  const ackRaw = text(formData, "acknowledgeBy");
  const acknowledgeBy = ackRaw ? parseDate(ackRaw) : null;

  if (!title) return "Add a title.";
  if (title.length > ANNOUNCEMENT_TITLE_MAX_LENGTH) return `Keep the title under ${ANNOUNCEMENT_TITLE_MAX_LENGTH} characters.`;
  if (body.length > ANNOUNCEMENT_BODY_MAX_LENGTH) return `Keep the message under ${ANNOUNCEMENT_BODY_MAX_LENGTH.toLocaleString()} characters.`;
  if (ackRaw && !acknowledgeBy) return "Enter a valid acknowledge-by date.";
  return {
    title,
    body,
    audienceKind,
    audienceIds: audienceKind === "ALL" ? [] : audienceIds,
    requiresAcknowledgement,
    acknowledgeBy: requiresAcknowledgement ? acknowledgeBy : null,
    pinned: formData.get("pinned") === "on",
  };
}

async function actorFor(...permissions: string[]) {
  const actor = await requireActor(...permissions);
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const user = await requireCurrentUser();
  return {
    ok: true as const,
    permissions: actor.actor.permissions,
    actor: { userId: user.id, organizationId: user.organizationId, audit: await getAuditRequestMetadata() },
  };
}

function revalidateAnnouncement(id?: string) {
  revalidatePath("/announcements");
  revalidatePath("/notifications");
  revalidatePath("/");
  if (id) revalidatePath(`/announcements/${id}`);
}

/** Create (no id) or save the draft. Editing a published one opens a new version. */
export async function saveAnnouncement(
  _prev: AnnouncementFormState,
  formData: FormData,
): Promise<AnnouncementFormState> {
  const auth = await actorFor(MANAGE);
  if (!auth.ok) return { status: "error", message: auth.message };
  const draft = parseDraft(formData);
  if (typeof draft === "string") return { status: "error", message: draft };

  const id = text(formData, "announcementId");
  if (!id) {
    const created = await createAnnouncement(auth.actor, draft);
    if (!created.ok) return { status: "error", message: created.error };
    revalidateAnnouncement(created.data.id);
    return { status: "success", message: "Draft saved.", id: created.data.id };
  }
  const saved = await saveAnnouncementDraft(auth.actor, id, draft);
  if (!saved.ok) return { status: "error", message: saved.error };
  revalidateAnnouncement(id);
  return {
    status: "success",
    message: saved.data.createdNewVersion
      ? `Saved as draft version ${saved.data.version}. Employees still see the published version until you publish.`
      : "Draft saved.",
    id,
  };
}

/** Save the form, then publish now or schedule. */
export async function publishAnnouncement(
  _prev: AnnouncementFormState,
  formData: FormData,
): Promise<AnnouncementFormState> {
  const auth = await actorFor(PUBLISH);
  if (!auth.ok) return { status: "error", message: auth.message };
  if (!auth.permissions.includes(MANAGE)) return { status: "error", message: "You need announcements.manage to edit before publishing." };

  const draft = parseDraft(formData);
  if (typeof draft === "string") return { status: "error", message: draft };

  let id = text(formData, "announcementId");
  if (!id) {
    const created = await createAnnouncement(auth.actor, draft);
    if (!created.ok) return { status: "error", message: created.error };
    id = created.data.id;
  } else if (formData.get("saveBeforePublish") !== "no") {
    const saved = await saveAnnouncementDraft(auth.actor, id, draft);
    if (!saved.ok) return { status: "error", message: saved.error };
  }

  const when = text(formData, "publishWhen");
  let publishAt: Date | null = null;
  if (when === "schedule") {
    const raw = text(formData, "publishAt");
    // datetime-local is entered in Trinidad and Tobago time (UTC−4, no DST).
    publishAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw) ? new Date(`${raw}:00.000-04:00`) : null;
    if (!publishAt || Number.isNaN(publishAt.getTime())) return { status: "error", message: "Choose when to publish.", id };
    if (publishAt.getTime() <= Date.now()) return { status: "error", message: "Choose a time in the future, or publish now.", id };
  }

  const outcome = await publishService(auth.actor, id, {
    materialChange: formData.get("materialChange") === "on",
    publishAt,
  });
  revalidateAnnouncement(id);
  if (!outcome.ok) return { status: "error", message: outcome.error, id };
  return {
    status: "success",
    message:
      outcome.data.status === "SCHEDULED"
        ? `Scheduled for ${outcome.data.recipients} people.`
        : `Version ${outcome.data.version} published.`,
    id,
  };
}

export async function archiveAnnouncement(
  _prev: AnnouncementFormState,
  formData: FormData,
): Promise<AnnouncementFormState> {
  const auth = await actorFor(PUBLISH);
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "announcementId");
  const outcome = await archiveService(auth.actor, id);
  revalidateAnnouncement(id);
  return outcome.ok
    ? { status: "success", message: "Announcement archived. Employees no longer see it.", id }
    : { status: "error", message: outcome.error, id };
}

/** Delete permanently (drafts freely; once published: publish permission + typed title). */
export async function deleteAnnouncement(
  _prev: AnnouncementFormState,
  formData: FormData,
): Promise<AnnouncementFormState> {
  const auth = await actorFor(MANAGE);
  if (!auth.ok) return { status: "error", message: auth.message };
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };
  const id = text(formData, "announcementId");
  const outcome = await deleteService(auth.actor, {
    announcementId: id,
    canPublish: auth.permissions.includes(PUBLISH),
    confirmTitle: text(formData, "confirmTitle"),
  });
  if (!outcome.ok) return { status: "error", message: outcome.error, id };
  revalidateAnnouncement(id);
  redirect("/announcements?deleted=1");
}

export async function remindAnnouncement(
  _prev: AnnouncementFormState,
  formData: FormData,
): Promise<AnnouncementFormState> {
  const auth = await actorFor(PUBLISH);
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "announcementId");
  const outcome = await sendAnnouncementReminder({
    announcementId: id,
    kind: "MANUAL",
    actor: auth.actor,
    organizationId: auth.actor.organizationId,
  });
  revalidateAnnouncement(id);
  return outcome.ok
    ? { status: "success", message: `Reminder sent to ${outcome.data.reminded}.`, id }
    : { status: "error", message: outcome.error, id };
}

/** Employee: "I have read and understood". */
export async function acknowledgeAnnouncement(
  _prev: AnnouncementFormState,
  formData: FormData,
): Promise<AnnouncementFormState> {
  let user;
  try {
    user = await requireCurrentUser();
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Sign in again." };
  }
  const id = text(formData, "announcementId");
  const outcome = await acknowledgeService(
    { userId: user.id, organizationId: user.organizationId, audit: await getAuditRequestMetadata() },
    id,
  );
  revalidateAnnouncement(id);
  return outcome.ok
    ? { status: "success", message: outcome.data.already ? "Already acknowledged." : "Thank you — acknowledged.", id }
    : { status: "error", message: outcome.error, id };
}

/** Tracking only ("opened"); called once when a recipient views it. */
export async function recordAnnouncementOpened(announcementId: string): Promise<void> {
  try {
    const user = await requireCurrentUser();
    await markAnnouncementOpened(user.id, announcementId);
  } catch {
    // Tracking is best-effort.
  }
}

/**
 * Attachments: PDF and images only, size-limited, content checked against
 * the type. No virus scanning yet, so only announcement authors upload.
 */
export async function uploadAnnouncementAttachment(
  _prev: AnnouncementFormState,
  formData: FormData,
): Promise<AnnouncementFormState> {
  const auth = await actorFor(MANAGE);
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "announcementId");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose a file.", id };
  if (!ANNOUNCEMENT_ATTACHMENT_MIME_TYPES.has(file.type)) {
    return { status: "error", message: "Attach a PDF or an image (PNG, JPEG, WebP).", id };
  }

  const announcement = await prisma.announcement.findFirst({
    where: { id, organizationId: auth.actor.organizationId, status: { not: "ARCHIVED" } },
    select: { id: true, _count: { select: { attachments: { where: { removedAt: null } } } } },
  });
  if (!announcement) return { status: "error", message: "We couldn't find this announcement. It may have been deleted — refresh the page.", id };
  if (announcement._count.attachments >= ANNOUNCEMENT_ATTACHMENTS_MAX) {
    return { status: "error", message: `Up to ${ANNOUNCEMENT_ATTACHMENTS_MAX} attachments.`, id };
  }

  const storageKey = `announcements/${auth.actor.organizationId}/${id}/${randomUUID()}`;
  let meta;
  try {
    meta = await storeUploadedFile({
      storageKey,
      file,
      resolveAbsolutePath: (key) => resolveStoredFileAbsolutePath(key, "announcements"),
      maxBytes: ANNOUNCEMENT_ATTACHMENT_MAX_BYTES,
      allowedMimeTypes: ANNOUNCEMENT_ATTACHMENT_MIME_TYPES,
    });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Upload failed.", id };
  }

  await prisma.$transaction(async (tx) => {
    const created = await tx.announcementAttachment.create({
      data: {
        announcementId: id,
        fileName: meta.fileName,
        mimeType: meta.mimeType ?? file.type,
        fileSize: meta.fileSize,
        storageKey: meta.storageKey,
        uploadedByUserId: auth.actor.userId,
      },
    });
    await recordAuditEvent(tx, {
      ...auth.actor.audit,
      userId: auth.actor.userId,
      organizationId: auth.actor.organizationId,
      moduleKey: ANNOUNCEMENT_MODULE_KEY,
      action: "ATTACH",
      entityType: ANNOUNCEMENT_ENTITY,
      entityId: id,
      description: `Attachment added: ${meta.fileName}`,
      newValues: { attachmentId: created.id, fileName: meta.fileName, fileSize: meta.fileSize, mimeType: meta.mimeType },
    });
  });
  revalidateAnnouncement(id);
  return { status: "success", message: `${meta.fileName} attached.`, id };
}

/** Soft removal: the row and file are kept for the record. */
export async function removeAnnouncementAttachment(
  _prev: AnnouncementFormState,
  formData: FormData,
): Promise<AnnouncementFormState> {
  const auth = await actorFor(MANAGE);
  if (!auth.ok) return { status: "error", message: auth.message };
  const id = text(formData, "announcementId");
  const attachmentId = text(formData, "attachmentId");
  const removed = await prisma.$transaction(async (tx) => {
    const updated = await tx.announcementAttachment.updateMany({
      where: { id: attachmentId, announcementId: id, removedAt: null, announcement: { organizationId: auth.actor.organizationId } },
      data: { removedAt: new Date(), removedByUserId: auth.actor.userId },
    });
    if (updated.count > 0) {
      await recordAuditEvent(tx, {
        ...auth.actor.audit,
        userId: auth.actor.userId,
        organizationId: auth.actor.organizationId,
        moduleKey: ANNOUNCEMENT_MODULE_KEY,
        action: "DETACH",
        entityType: ANNOUNCEMENT_ENTITY,
        entityId: id,
        description: "Attachment removed from the announcement (file kept)",
        newValues: { attachmentId },
      });
    }
    return updated.count;
  });
  revalidateAnnouncement(id);
  return removed > 0
    ? { status: "success", message: "Attachment removed.", id }
    : { status: "error", message: "We couldn't find this attachment. It may have been deleted — refresh the page.", id };
}

/** Work location for the "location" audience (people.manage). Set or change only; audited. */
export async function setEmployeeWorkLocation(
  _prev: AnnouncementFormState,
  formData: FormData,
): Promise<AnnouncementFormState> {
  const auth = await actorFor("people.manage");
  if (!auth.ok) return { status: "error", message: auth.message };
  const employeeId = text(formData, "employeeId");
  const locationId = text(formData, "locationId");
  const [employee, location] = await Promise.all([
    prisma.employee.findFirst({ where: { id: employeeId, organizationId: auth.actor.organizationId }, select: { id: true } }),
    locationId
      ? prisma.location.findFirst({ where: { id: locationId, organizationId: auth.actor.organizationId }, select: { id: true, name: true } })
      : Promise.resolve(null),
  ]);
  if (!employee) return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  if (!location) return { status: "error", message: "Choose a location." };

  await prisma.$transaction(async (tx) => {
    const before = await tx.employeeWorkLocation.findUnique({ where: { employeeId } });
    await tx.employeeWorkLocation.upsert({
      where: { employeeId },
      create: { employeeId, organizationId: auth.actor.organizationId, locationId: location.id, assignedByUserId: auth.actor.userId },
      update: { locationId: location.id, assignedByUserId: auth.actor.userId },
    });
    await recordAuditEvent(tx, {
      ...auth.actor.audit,
      userId: auth.actor.userId,
      organizationId: auth.actor.organizationId,
      moduleKey: "people",
      action: "UPDATE",
      entityType: "EmployeeWorkLocation",
      entityId: employeeId,
      description: `Work location set to ${location.name}`,
      oldValues: before ? { locationId: before.locationId } : null,
      newValues: { locationId: location.id },
    });
  });
  revalidatePath("/announcements/work-locations");
  return { status: "success", message: `Work location set to ${location.name}.` };
}

/** Live audience size for the editor (Board always excluded). */
export async function previewAnnouncementAudience(kind: string, ids: string[]): Promise<number | null> {
  const auth = await requireActor(MANAGE);
  if (!auth.ok) return null;
  const user = await requireCurrentUser();
  const audienceKind = (["ALL", "DEPARTMENT", "LOCATION", "ROLE"] as const).includes(kind as AnnouncementKind)
    ? (kind as AnnouncementKind)
    : "ALL";
  const audience = await resolveAnnouncementAudience({
    organizationId: user.organizationId,
    kind: audienceKind,
    ids: audienceKind === "ALL" ? [] : ids.slice(0, 200),
  });
  return audience.length;
}

/** Banner data: announcements this user still has to acknowledge. */
export async function fetchAnnouncementsToAcknowledge(): Promise<{ id: string; title: string; acknowledgeBy: string | null }[]> {
  // Read-only and run on every page change: remember the user and settings
  // for this one call (cache() does nothing inside actions).
  return withRequestMemo(loadAnnouncementsToAcknowledge);
}

async function loadAnnouncementsToAcknowledge(): Promise<{ id: string; title: string; acknowledgeBy: string | null }[]> {
  const user = await getCurrentUser();
  if (!user?.isActive) return [];
  try {
    const { needsAck } = await getAnnouncementHighlights(user.id, user.organizationId);
    return needsAck.map((a) => ({ id: a.id, title: a.title, acknowledgeBy: a.acknowledgeBy }));
  } catch {
    return [];
  }
}
