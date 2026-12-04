"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { deleteStoredFile } from "@/src/lib/stored-file";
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
  if (!organizationId) return { status: "error", message: "No organisation for this session." };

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
