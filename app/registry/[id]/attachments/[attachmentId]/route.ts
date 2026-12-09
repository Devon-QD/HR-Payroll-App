import { prisma } from "@/lib/prisma";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { canSeeRecord, getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";
import { readRegistryFile, resolveRegistryFileAbsolutePath } from "@/src/modules/registry/lib/store-registry-file";
import { REGISTRY_MODULE_KEY } from "@/src/modules/registry/services/registry-service";

export const dynamic = "force-dynamic";

/**
 * Downloads a register attachment. The record's own visibility rule applies
 * (organisation, department, confidentiality, recycle bin); anything else
 * is a plain 404. Downloads of confidential records are audited.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string; attachmentId: string }> }) {
  const { id, attachmentId } = await context.params;
  const viewer = await getRegistryViewer();
  if (!viewer || !viewer.settings.enabled || !hasWorkspaceAccess(viewer)) return new Response("Not found", { status: 404 });

  const attachment = await prisma.registryRecordAttachment.findFirst({
    where: { id: attachmentId, recordId: id, organizationId: viewer.organizationId, removedAt: null },
    select: {
      id: true,
      record: { select: { organizationId: true, createdByUserId: true, departmentId: true, confidentiality: true, deletedAt: true, referenceNumber: true } },
      storedFile: { select: { fileName: true, mimeType: true, fileSize: true, storageKey: true, archivedAt: true } },
    },
  });
  if (!attachment || attachment.storedFile.archivedAt || !canSeeRecord(viewer, attachment.record)) {
    return new Response("Not found", { status: 404 });
  }
  try {
    resolveRegistryFileAbsolutePath(attachment.storedFile.storageKey);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  try {
    const bytes = await readRegistryFile(attachment.storedFile.storageKey);
    if (attachment.record.confidentiality !== "NORMAL") {
      await recordAuditEvent(prisma, {
        userId: viewer.userId,
        organizationId: viewer.organizationId,
        moduleKey: REGISTRY_MODULE_KEY,
        action: "DOWNLOAD",
        entityType: "RegistryRecordAttachment",
        entityId: attachment.id,
        description: `Downloaded ${attachment.storedFile.fileName} from confidential ${attachment.record.referenceNumber ?? "draft"}`,
      });
    }
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": attachment.storedFile.mimeType || "application/octet-stream",
        "Content-Length": String(attachment.storedFile.fileSize ?? bytes.byteLength),
        "Content-Disposition": storedFileContentDisposition(attachment.storedFile.fileName, request),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("File missing", { status: 404 });
  }
}
