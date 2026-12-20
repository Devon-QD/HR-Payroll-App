import { readFile } from "node:fs/promises";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { resolveLeaveAttachmentAbsolutePath } from "@/src/modules/hr/lib/store-leave-attachment";
import { MEDICAL_PERMISSION } from "@/src/modules/hr/services/sick-decisions";

export const dynamic = "force-dynamic";

const canInline = (mimeType: string | null) => mimeType === "application/pdf" || Boolean(mimeType?.startsWith("image/"));

/** A sick leave case document: leave.medical.view only, every view and download logged. */
export async function GET(request: Request, context: { params: Promise<{ id: string; documentId: string }> }) {
  const { id: caseId, documentId } = await context.params;
  const user = await getCurrentUser();
  if (!user?.isActive || !user.organizationId) return new Response("Not found", { status: 404 });
  const capabilities = await getUserCapabilities();
  if (!capabilities?.can(MEDICAL_PERMISSION)) return new Response("Not found", { status: 404 });
  const doc = await prisma.sickCaseDocument.findFirst({
    where: { id: documentId, caseId, sickCase: { organizationId: user.organizationId } },
    select: { fileName: true, storageKey: true, mimeType: true, fileSize: true, sickCase: { select: { caseNumber: true } } },
  });
  if (!doc) return new Response("Not found", { status: 404 });
  let bytes: Buffer;
  try {
    bytes = await readFile(resolveLeaveAttachmentAbsolutePath(doc.storageKey));
  } catch {
    return new Response("File missing", { status: 404 });
  }
  const asked = new URL(request.url).searchParams.get("disposition");
  const disposition: "inline" | "attachment" = asked === "attachment" || !canInline(doc.mimeType) ? "attachment" : "inline";
  const metadata = await getAuditRequestMetadata();
  try {
    await prisma.auditEvent.create({
      data: {
        userId: user.id,
        organizationId: user.organizationId,
        moduleKey: "hr",
        action: disposition === "attachment" ? "DOWNLOAD" : "VIEW",
        entityType: "SickCaseDocument",
        entityId: documentId,
        description: `${disposition === "attachment" ? "Downloaded" : "Viewed"} sick leave case document “${doc.fileName}” (${doc.sickCase.caseNumber})`,
        newValues: { caseId },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  } catch (error) {
    console.error("Sick case document audit failed:", error);
  }
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": doc.mimeType || "application/octet-stream",
      "Content-Length": String(doc.fileSize ?? bytes.byteLength),
      "Content-Disposition": `${disposition}; filename="${doc.fileName.replace(/["\r\n]/g, "_")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
