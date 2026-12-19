"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/prisma";
import { deleteStoredFile, resolveStoredFileAbsolutePath, storeUploadedFile } from "@/src/lib/stored-file";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  canEdit,
  canRemove,
  canWrite,
  type CommentEntity,
  type CommentViewer,
  type CommentVisibility,
  readableVisibilities,
  validateCommentBody,
} from "@/src/modules/admin/lib/record-comments";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";

export type CommentFormState = { status: "idle" | "success" | "error"; message: string };

function recordPaths(entity: CommentEntity, entityId: string) {
  return entity === "EMPLOYEE" ? [`/people/employees/${entityId}`, "/me"] : [`/assets/${entityId}`];
}

async function viewerOrNull(): Promise<(CommentViewer & { organizationId: string; name: string }) | null> {
  const session = await requireActor();
  if (!session.ok) return null;
  const capabilities = session.actor;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const user = await prisma.user.findUnique({ where: { id: capabilities.userId }, select: { firstName: true, lastName: true } });
  return {
    userId: capabilities.userId,
    employeeId: capabilities.employeeId ?? null,
    can: (code: string) => capabilities.can(code),
    organizationId,
    name: user ? `${user.firstName} ${user.lastName}`.trim() : "Someone",
  };
}

async function entityExists(organizationId: string, entity: CommentEntity, entityId: string) {
  return entity === "EMPLOYEE"
    ? Boolean(await prisma.employee.findFirst({ where: { id: entityId, organizationId }, select: { id: true } }))
    : Boolean(await prisma.asset.findFirst({ where: { id: entityId, organizationId }, select: { id: true } }));
}

export async function addRecordComment(_previous: CommentFormState, formData: FormData): Promise<CommentFormState> {
  const viewer = await viewerOrNull();
  if (!viewer) return { status: "error", message: "Sign in again to continue." };
  const entity = formData.get("entity");
  const entityId = String(formData.get("entityId") ?? "");
  const visibility = formData.get("visibility");
  if ((entity !== "EMPLOYEE" && entity !== "ASSET") || (visibility !== "INTERNAL" && visibility !== "EMPLOYEE")) {
    return { status: "error", message: "This note can't be saved." };
  }
  if (!canWrite(entity, entityId, visibility, viewer) || !(await entityExists(viewer.organizationId, entity, entityId))) {
    return { status: "error", message: "You can't add notes here." };
  }
  const file = formData.get("attachment");
  const hasFile = file instanceof File && file.size > 0;
  const rawBody = String(formData.get("body") ?? "");
  const body = validateCommentBody(rawBody.trim() || !hasFile ? rawBody : "(attachment)");
  if (!body.ok) return { status: "error", message: body.message };

  // Scanned for viruses before it is saved (storeUploadedFile).
  let attachment: { attachmentName: string; attachmentKey: string; attachmentMime: string; attachmentSize: number } | null = null;
  if (hasFile) {
    try {
      const meta = await storeUploadedFile({
        storageKey: `comments/${viewer.organizationId}/${entity.toLowerCase()}/${entityId}/${randomUUID()}`,
        file,
        resolveAbsolutePath: (key) => resolveStoredFileAbsolutePath(key, "comments"),
      });
      attachment = {
        attachmentName: meta.fileName,
        attachmentKey: meta.storageKey,
        attachmentMime: meta.mimeType ?? file.type,
        attachmentSize: meta.fileSize,
      };
    } catch (error) {
      return { status: "error", message: error instanceof Error ? error.message : "The attachment could not be saved." };
    }
  }

  // Only people who can read this thread can be notified.
  const requested = formData.getAll("notify").map(String).filter(Boolean);
  const candidates = requested.length
    ? await prisma.user.findMany({ where: { id: { in: requested }, organizationId: viewer.organizationId, isActive: true }, select: { id: true } })
    : [];
  const mentionUserIds = candidates.map((user) => user.id).filter((id) => id !== viewer.userId);

  const metadata = await getAuditRequestMetadata(formData);
  const comment = await prisma.$transaction(async (tx) => {
    const created = await tx.recordComment.create({
      data: {
        organizationId: viewer.organizationId,
        entity,
        entityId,
        visibility: visibility as CommentVisibility,
        body: body.value,
        authorUserId: viewer.userId,
        mentionUserIds,
        ...(attachment ?? {}),
      },
    });
    await recordAuditEvent(tx, {
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: entity === "EMPLOYEE" ? "hr" : "assets",
      action: "COMMENT",
      entityType: entity === "EMPLOYEE" ? "Employee" : "Asset",
      entityId,
      description: `Added ${visibility === "INTERNAL" ? "an internal" : "a shared"} note (${body.value.length} characters${attachment ? ", with an attachment" : ""}).`,
      ...metadata,
    });
    return created;
  });

  // Who hears about it: people chosen to notify; on a shared employee
  // thread, the employee (when staff write) or the staff who wrote in it
  // (when the employee writes).
  const recipients = new Set(mentionUserIds);
  if (entity === "EMPLOYEE" && visibility === "EMPLOYEE") {
    if (viewer.employeeId === entityId) {
      const staff = await prisma.recordComment.findMany({
        where: { organizationId: viewer.organizationId, entity, entityId, visibility: "EMPLOYEE", authorUserId: { not: viewer.userId } },
        select: { authorUserId: true },
        distinct: ["authorUserId"],
      });
      for (const row of staff) recipients.add(row.authorUserId);
    } else {
      const subject = await prisma.user.findFirst({ where: { employeeId: entityId, isActive: true }, select: { id: true } });
      if (subject) recipients.add(subject.id);
    }
  }
  recipients.delete(viewer.userId);
  if (recipients.size > 0) {
    const subjectUsers = entity === "EMPLOYEE"
      ? await prisma.user.findMany({ where: { employeeId: entityId }, select: { id: true } })
      : [];
    const subjectIds = new Set(subjectUsers.map((user) => user.id));
    const ids = [...recipients];
    const staffIds = ids.filter((id) => !subjectIds.has(id));
    const employeeIds = ids.filter((id) => subjectIds.has(id));
    const href = entity === "EMPLOYEE" ? `/people/employees/${entityId}#comments` : `/assets/${entityId}#comments`;
    const notify = (userIds: string[], actionUrl: string) =>
      notifyWithPreferences({
        type: "comments",
        userIds,
        title: `${viewer.name} added a note`,
        // Notes can be sensitive: the text stays in the app.
        message: entity === "EMPLOYEE" ? "Open the record to read it." : "Open the asset to read it.",
        actionUrl,
        relatedType: "RecordComment",
        relatedId: comment.id,
      }).catch((error) => console.error("[comments] notify failed:", error));
    if (staffIds.length) await notify(staffIds, href);
    if (employeeIds.length) await notify(employeeIds, "/me#comments");
  }

  for (const path of recordPaths(entity, entityId)) revalidatePath(path);
  return { status: "success", message: "Note added." };
}

export async function removeRecordComment(_previous: CommentFormState, formData: FormData): Promise<CommentFormState> {
  const viewer = await viewerOrNull();
  if (!viewer) return { status: "error", message: "Sign in again to continue." };
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };
  const comment = await prisma.recordComment.findFirst({
    where: { id: String(formData.get("commentId") ?? ""), organizationId: viewer.organizationId },
  });
  if (
    !comment ||
    !readableVisibilities(comment.entity, comment.entityId, viewer).includes(comment.visibility) ||
    !canRemove(comment, viewer)
  ) {
    return { status: "error", message: "You can't remove this note." };
  }
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.recordComment.update({
      where: { id: comment.id },
      data: {
        deletedAt: new Date(),
        deletedByUserId: viewer.userId,
        body: "",
        attachmentName: null,
        attachmentKey: null,
        attachmentMime: null,
        attachmentSize: null,
      },
    });
    await recordAuditEvent(tx, {
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: comment.entity === "EMPLOYEE" ? "hr" : "assets",
      action: "REMOVE_COMMENT",
      entityType: comment.entity === "EMPLOYEE" ? "Employee" : "Asset",
      entityId: comment.entityId,
      description: "Removed a note.",
      ...metadata,
    });
  });
  if (comment.attachmentKey) {
    await deleteStoredFile(comment.attachmentKey, (key) => resolveStoredFileAbsolutePath(key, "comments")).catch((error) =>
      console.error("[comments] attachment delete failed:", error),
    );
  }
  for (const path of recordPaths(comment.entity, comment.entityId)) revalidatePath(path);
  return { status: "success", message: "Note removed." };
}

/** The author corrects their own note. It shows as edited; the audit trail notes the change. */
export async function updateRecordComment(_previous: CommentFormState, formData: FormData): Promise<CommentFormState> {
  const viewer = await viewerOrNull();
  if (!viewer) return { status: "error", message: "Sign in again to continue." };
  const comment = await prisma.recordComment.findFirst({
    where: { id: String(formData.get("commentId") ?? ""), organizationId: viewer.organizationId },
  });
  if (!comment || !canEdit(comment, viewer)) {
    return { status: "error", message: "Only the person who wrote this note can change it." };
  }
  const rawBody = String(formData.get("body") ?? "");
  const body = validateCommentBody(rawBody.trim() || !comment.attachmentKey ? rawBody : "(attachment)");
  if (!body.ok) return { status: "error", message: body.message };
  if (body.value === comment.body) return { status: "success", message: "No changes." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.recordComment.update({ where: { id: comment.id }, data: { body: body.value, editedAt: new Date() } });
    await recordAuditEvent(tx, {
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: comment.entity === "EMPLOYEE" ? "hr" : "assets",
      action: "EDIT_COMMENT",
      entityType: comment.entity === "EMPLOYEE" ? "Employee" : "Asset",
      entityId: comment.entityId,
      // Notes can be sensitive: lengths only, as when they are added.
      description: `Edited a note (${comment.body.length} to ${body.value.length} characters).`,
      ...metadata,
    });
  });
  for (const path of recordPaths(comment.entity, comment.entityId)) revalidatePath(path);
  return { status: "success", message: "Note updated." };
}
