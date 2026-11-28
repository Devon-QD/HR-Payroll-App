import { readFile } from "node:fs/promises";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { resolveEmployeeFileAttachmentAbsolutePath } from "@/src/modules/hr/lib/store-employee-file-attachment";
import { isStoredFileInVersionChain } from "@/src/modules/hr/lib/stored-file-version-chain";

export async function serveEmployeeFileVersion(input: {
  organizationId: string;
  currentStoredFileId: string | null | undefined;
  targetStoredFileId: string;
  userId: string;
  entityType: string;
  entityId: string;
  description: string;
  request?: Request;
}): Promise<Response> {
  if (!input.currentStoredFileId) {
    return new Response("Not found", { status: 404 });
  }

  const inChain = await isStoredFileInVersionChain(
    input.currentStoredFileId,
    input.targetStoredFileId,
  );
  if (!inChain) {
    return new Response("Not found", { status: 404 });
  }

  const file = await prisma.storedFile.findFirst({
    where: {
      id: input.targetStoredFileId,
      organizationId: input.organizationId,
    },
    select: {
      id: true,
      storageKey: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
      archivedAt: true,
    },
  });

  if (!file || file.archivedAt) {
    return new Response("Not found", { status: 404 });
  }

  try {
    let absolutePath: string;
    try {
      absolutePath = resolveEmployeeFileAttachmentAbsolutePath(file.storageKey);
    } catch {
      return new Response("Not found", { status: 404 });
    }

    const bytes = await readFile(absolutePath);
    const metadata = await getAuditRequestMetadata();

    await prisma.auditEvent.create({
      data: {
        userId: input.userId,
        moduleKey: "hr",
        action: "DOWNLOAD",
        entityType: input.entityType,
        entityId: input.entityId,
        description: input.description,
        newValues: {
          storageKey: file.storageKey,
          storedFileId: file.id,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType || "application/octet-stream",
        "Content-Length": String(file.fileSize ?? bytes.byteLength),
        "Content-Disposition": storedFileContentDisposition(
          file.fileName,
          input.request,
        ),
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
