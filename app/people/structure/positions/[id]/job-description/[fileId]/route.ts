import { prisma } from "@/lib/prisma";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { heldPositionIds } from "@/src/modules/hr/data/get-position-job-description-files";
import { canOpenJobDescriptionFile } from "@/src/modules/hr/lib/job-description-file-rules";
import { readJobDescriptionFile } from "@/src/modules/hr/lib/position-job-description-file";

export const dynamic = "force-dynamic";

/**
 * A position's job description file. HR: any version. People directory
 * viewers and the position's own holders: the current version.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const [{ id: positionId, fileId }, capabilities, organizationId] = await Promise.all([params, getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities || !organizationId) return new Response("Not found", { status: 404 });
  const row = await prisma.positionJobDescriptionFile.findFirst({
    where: { id: fileId, positionId, organizationId },
    select: { isCurrent: true, storedFile: { select: { storageKey: true, fileName: true, mimeType: true } } },
  });
  if (!row) return new Response("Not found", { status: 404 });
  const held = await heldPositionIds(capabilities.employeeId);
  const allowed = canOpenJobDescriptionFile({
    isCurrent: row.isCurrent,
    canManage: capabilities.can("people.manage"),
    canViewDirectory: capabilities.can("people.directory.view"),
    holdsPosition: held.includes(positionId),
  });
  if (!allowed) return new Response("Not found", { status: 404 });
  let bytes: Buffer;
  try {
    bytes = await readJobDescriptionFile(row.storedFile.storageKey);
  } catch {
    return new Response("The file is missing from storage.", { status: 404 });
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": row.storedFile.mimeType ?? "application/octet-stream",
      "content-disposition": storedFileContentDisposition(row.storedFile.fileName, request),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
