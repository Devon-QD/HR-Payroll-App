import { prisma } from "@/lib/prisma";
import { readStoredFile, resolveStoredFileAbsolutePath, storedFileContentDisposition } from "@/src/lib/stored-file";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const dynamic = "force-dynamic";

/** The document behind an exception: people who manage leave. It may be medical. */
export async function GET(request: Request, { params }: { params: Promise<{ overrideId: string }> }) {
  const [{ overrideId }, capabilities, organizationId] = await Promise.all([params, getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities?.can("leave.manage") || !organizationId) return new Response("Not found", { status: 404 });
  const row = await prisma.leaveOverride.findFirst({ where: { id: overrideId, organizationId }, select: { fileStorageKey: true, fileName: true, fileMimeType: true } });
  if (!row?.fileStorageKey) return new Response("Not found", { status: 404 });
  const bytes = await readStoredFile(row.fileStorageKey, (key) => resolveStoredFileAbsolutePath(key, "leave-exceptions"));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": row.fileMimeType ?? "application/octet-stream",
      "content-disposition": storedFileContentDisposition(row.fileName ?? "document", request),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
