"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { deleteStoredFile } from "@/src/lib/stored-file";
import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { createStoredFileRecord, sha256Hex } from "@/src/modules/hr/lib/create-stored-file-record";
import { resolveJobDescriptionFilePath, storeJobDescriptionFile } from "@/src/modules/hr/lib/position-job-description-file";

export type JobDescriptionUploadState = { status: "idle" | "error" | "success"; message: string; fieldErrors?: Record<string, string> };

/**
 * HR uploads a new version of a position's job description (PDF or Word).
 * The new version becomes current; earlier versions are kept.
 */
export async function uploadPositionJobDescription(_previous: JobDescriptionUploadState, formData: FormData): Promise<JobDescriptionUploadState> {
  const result = await requireActor("people.manage");
  if (!result.ok) return { status: "error", message: result.message };
  const actor = result.actor;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const positionId = typeof formData.get("positionId") === "string" ? String(formData.get("positionId")) : "";
  const noteRaw = formData.get("note");
  const note = typeof noteRaw === "string" ? noteRaw.trim().slice(0, 500) : "";
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Choose the job description file.", fieldErrors: { file: "Choose a PDF or Word file." } };
  }

  const position = await prisma.position.findFirst({
    where: { id: positionId, department: { organizationId } },
    select: { id: true, title: true },
  });
  if (!position) return { status: "error", message: "This position no longer exists." };

  const latest = await prisma.positionJobDescriptionFile.findFirst({
    where: { positionId: position.id },
    orderBy: { versionNumber: "desc" },
    select: { versionNumber: true },
  });
  const version = (latest?.versionNumber ?? 0) + 1;

  let meta;
  try {
    meta = await storeJobDescriptionFile({ positionId: position.id, version, file });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The file could not be stored.";
    return { status: "error", message, fieldErrors: { file: message } };
  }

  try {
    const checksum = sha256Hex(Buffer.from(await file.arrayBuffer()));
    await prisma.$transaction(async (tx) => {
      const storedFileId = await createStoredFileRecord({ organizationId, meta, uploadedByUserId: actor.userId, checksumSha256: checksum }, tx);
      await tx.positionJobDescriptionFile.updateMany({ where: { positionId: position.id, isCurrent: true }, data: { isCurrent: false } });
      await tx.positionJobDescriptionFile.create({
        data: { organizationId, positionId: position.id, versionNumber: version, storedFileId, note: note || null, isCurrent: true, uploadedByUserId: actor.userId },
      });
      const metadata = await getAuditRequestMetadata(formData);
      await recordAuditEvent(tx, {
        userId: actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "position.job_description.upload",
        entityType: "Position",
        entityId: position.id,
        description: `Job description version ${version} uploaded for ${position.title}.`,
        newValues: { version, fileName: meta.fileName, fileSize: meta.fileSize },
        ...metadata,
      });
    });
  } catch (error) {
    // Version number taken by a simultaneous upload, or the database refused: drop the file.
    await deleteStoredFile(meta.storageKey, resolveJobDescriptionFilePath);
    console.error("[job-description] upload failed:", error);
    return { status: "error", message: "The upload could not be saved. Try again." };
  }

  revalidatePath(`/people/structure/positions/${position.id}`);
  revalidatePath("/people/structure");
  revalidatePath("/me/job-description");
  return { status: "success", message: `Version ${version} uploaded and now current.` };
}

export type JobDescriptionRemoveResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * Remove one job description version uploaded in error (wrong file or wrong
 * position). The file is deleted; if it was the current version, the one
 * before it becomes current again. Respects "Allow deleting entries made in
 * error". Same permission as uploading.
 */
export async function removePositionJobDescription(input: { fileId: string; reason: string }): Promise<JobDescriptionRemoveResult> {
  const result = await requireActor("people.manage");
  if (!result.ok) return { ok: false, message: result.message };
  const actor = result.actor;
  const organizationId = await getSessionOrganizationId();
  const allowed = await assertRecordDeletionAllowed(organizationId);
  if (!allowed.ok) return allowed;
  const reason = input.reason.trim().slice(0, 500);
  if (reason.length < 3) return { ok: false, message: "Say briefly why it is being removed." };

  const file = await prisma.positionJobDescriptionFile.findFirst({
    where: { id: input.fileId, organizationId: organizationId! },
    include: { position: { select: { id: true, title: true } }, storedFile: { select: { id: true, storageKey: true, fileName: true, legalHold: true } } },
  });
  if (!file) return { ok: false, message: "That file has already been removed." };
  if (file.storedFile.legalHold) return { ok: false, message: "This file is on legal hold, so it can't be removed." };

  let restoredVersion: number | null = null;
  try {
    restoredVersion = await prisma.$transaction(async (tx) => {
      await tx.positionJobDescriptionFile.delete({ where: { id: file.id } });
      await tx.storedFile.delete({ where: { id: file.storedFile.id } });
      let restored: number | null = null;
      if (file.isCurrent) {
        const previous = await tx.positionJobDescriptionFile.findFirst({
          where: { positionId: file.positionId },
          orderBy: { versionNumber: "desc" },
          select: { id: true, versionNumber: true },
        });
        if (previous) {
          await tx.positionJobDescriptionFile.update({ where: { id: previous.id }, data: { isCurrent: true } });
          restored = previous.versionNumber;
        }
      }
      const metadata = await getAuditRequestMetadata();
      await recordAuditEvent(tx, {
        userId: actor.userId,
        organizationId,
        moduleKey: "hr",
        action: "position.job_description.remove",
        entityType: "Position",
        entityId: file.position.id,
        description: `Job description version ${file.versionNumber} removed from ${file.position.title}: ${reason}`,
        oldValues: { version: file.versionNumber, fileName: file.storedFile.fileName, wasCurrent: file.isCurrent, note: file.note },
        newValues: { reason, currentVersion: restored },
        ...metadata,
      });
      return restored;
    });
  } catch (error) {
    console.error("[job-description] remove failed:", error);
    return { ok: false, message: "The file could not be removed. Try again." };
  }

  // The record is gone; a leftover file on disk is only tidied up.
  try {
    await deleteStoredFile(file.storedFile.storageKey, resolveJobDescriptionFilePath);
  } catch (error) {
    console.error("[job-description] file cleanup failed:", error);
  }

  revalidatePath(`/people/structure/positions/${file.position.id}`);
  revalidatePath("/people/structure");
  revalidatePath("/me/job-description");
  return {
    ok: true,
    message: file.isCurrent
      ? restoredVersion
        ? `Removed. Version ${restoredVersion} is current again.`
        : "Removed. This position has no job description now."
      : `Version ${file.versionNumber} removed.`,
  };
}
