import { readFile } from "node:fs/promises";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { resolveStoredFileAbsolutePath, storedFileContentDisposition } from "@/src/lib/stored-file";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { viewerAccessFor } from "@/src/modules/employment-config/data/load-employment-config";
import { canReadField } from "@/src/modules/employment-config/lib/catalog";
import { EMPLOYMENT_FILE_PREFIX } from "@/src/modules/employment-config/services/employment-record-service";

export const dynamic = "force-dynamic";

const NOT_FOUND = () => new Response("Not found", { status: 404 });

/**
 * Download of a FILE custom field on an employment record. The viewer must be
 * able to open the record (as on the contract pages) and read the field
 * (its access level); anything else is a 404 so nothing is disclosed.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; recordId: string; fieldKey: string }> },
) {
  const { id, recordId, fieldKey } = await context.params;
  const user = await getCurrentUser();
  if (!user?.isActive) return NOT_FOUND();
  const capabilities = await getUserCapabilities();
  if (!capabilities) return NOT_FOUND();

  const isOwn = capabilities.employeeId === id;
  const canOpenRecord =
    capabilities.canAny("people.manage", "contracts.manage") || (isOwn && capabilities.can("people.profile.view_own"));
  if (!canOpenRecord) return NOT_FOUND();

  const value = await prisma.employmentFieldValue.findFirst({
    where: {
      record: { id: recordId, employeeId: id, organizationId: user.organizationId },
      definition: { key: fieldKey, fieldType: "FILE", organizationId: user.organizationId },
    },
    select: { valueRefId: true, definition: { select: { accessLevel: true } } },
  });
  if (!value?.valueRefId) return NOT_FOUND();

  const access = value.definition.accessLevel === "REMUNERATION" || value.definition.accessLevel === "HR_ONLY" ? value.definition.accessLevel : "ALL";
  if (!canReadField({ access }, viewerAccessFor(capabilities, id))) return NOT_FOUND();

  const file = await prisma.storedFile.findFirst({
    where: { id: value.valueRefId, organizationId: user.organizationId },
    select: { id: true, storageKey: true, fileName: true, mimeType: true, fileSize: true },
  });
  if (!file) return NOT_FOUND();

  let bytes: Buffer;
  try {
    bytes = await readFile(resolveStoredFileAbsolutePath(file.storageKey, EMPLOYMENT_FILE_PREFIX));
  } catch {
    return new Response("File missing", { status: 404 });
  }

  const metadata = await getAuditRequestMetadata();
  await prisma.auditEvent.create({
    data: {
      userId: user.id,
      moduleKey: "employment_config",
      action: "DOWNLOAD",
      entityType: "EmploymentRecord",
      entityId: recordId,
      description: `Downloaded ${fieldKey} file ${file.fileName}.`,
      newValues: { fieldKey, storedFileId: file.id },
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
      "Content-Disposition": storedFileContentDisposition(file.fileName, request),
      "Cache-Control": "private, no-store",
    },
  });
}
