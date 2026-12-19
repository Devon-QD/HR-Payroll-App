import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { createStoredFileRecord } from "@/src/modules/hr/lib/create-stored-file-record";
import { canEditRecord, canSeeRecord, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { storeRegistryFile } from "@/src/modules/registry/lib/store-registry-file";
import { REGISTRY_MODULE_KEY, RegistryError } from "@/src/modules/registry/services/registry-service";

/**
 * Documents attached to a register record. Files go through the shared
 * stored-file service (type sniffing, size limit, malware scan, retention,
 * legal hold). Removing an attachment hides it and keeps the file under
 * retention; the history records who removed it and why.
 */
export async function addAttachment(
  viewer: RegistryViewer,
  recordId: string,
  file: File,
  label: string | null,
  meta: Partial<AuditRequestMetadata>,
): Promise<void> {
  const record = await prisma.registryRecord.findFirst({ where: { id: recordId, organizationId: viewer.organizationId } });
  if (!record || !canSeeRecord(viewer, record)) throw new RegistryError("We couldn't find this record. It may have been deleted — refresh the page.");
  if (!canEditRecord(viewer, record)) throw new RegistryError("You don't have access to add documents to this reference. Ask a Registry manager if you need it.");
  const cleanLabel = label?.trim().slice(0, 200) || null;
  let stored;
  try {
    stored = await storeRegistryFile({ organizationId: viewer.organizationId, recordId, file });
  } catch (error) {
    throw new RegistryError(error instanceof Error ? error.message : "The file could not be stored.");
  }
  await prisma.$transaction(async (tx) => {
    const storedFileId = await createStoredFileRecord(
      { organizationId: viewer.organizationId, meta: stored, uploadedByUserId: viewer.userId, legalHold: record.legalHold },
      tx,
    );
    const attachment = await tx.registryRecordAttachment.create({
      data: { organizationId: viewer.organizationId, recordId, storedFileId, label: cleanLabel, addedByUserId: viewer.userId },
      select: { id: true },
    });
    await tx.registryRecordActivity.create({
      data: {
        organizationId: viewer.organizationId,
        recordId,
        kind: "ATTACHMENT_ADDED",
        message: cleanLabel ? `${cleanLabel} (${stored.fileName})` : stored.fileName,
        userId: viewer.userId,
      },
    });
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "ATTACH",
      entityType: "RegistryRecordAttachment",
      entityId: attachment.id,
      description: `Attached ${stored.fileName} to ${record.referenceNumber ?? "draft"}`,
    });
  });
}

export async function removeAttachment(
  viewer: RegistryViewer,
  attachmentId: string,
  reason: string,
  meta: Partial<AuditRequestMetadata>,
): Promise<string> {
  const why = reason.trim();
  if (why.length < 5) throw new RegistryError("Give the reason for removing the document.");
  return prisma.$transaction(async (tx) => {
    const attachment = await tx.registryRecordAttachment.findFirst({
      where: { id: attachmentId, organizationId: viewer.organizationId, removedAt: null },
      include: { record: true, storedFile: { select: { fileName: true } } },
    });
    if (!attachment || !canSeeRecord(viewer, attachment.record)) throw new RegistryError("We couldn't find this document. It may have been deleted — refresh the page.");
    if (!canEditRecord(viewer, attachment.record)) throw new RegistryError("You don't have access to remove documents from this reference. Ask a Registry manager if you need it.");
    if (attachment.record.legalHold) throw new RegistryError("This reference is on legal hold, so its documents can't be removed. Ask a Registry manager to lift the hold first.");
    await tx.registryRecordAttachment.update({
      where: { id: attachment.id },
      data: { removedAt: new Date(), removedByUserId: viewer.userId, removeReason: why },
    });
    await tx.registryRecordActivity.create({
      data: {
        organizationId: viewer.organizationId,
        recordId: attachment.recordId,
        kind: "ATTACHMENT_REMOVED",
        message: attachment.storedFile.fileName,
        reason: why,
        userId: viewer.userId,
      },
    });
    await recordAuditEvent(tx, {
      ...meta,
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: REGISTRY_MODULE_KEY,
      action: "DETACH",
      entityType: "RegistryRecordAttachment",
      entityId: attachment.id,
      description: `Removed ${attachment.storedFile.fileName} from ${attachment.record.referenceNumber ?? "draft"}: ${why}`,
    });
    return attachment.recordId;
  });
}
