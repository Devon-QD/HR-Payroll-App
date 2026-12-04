import { prisma } from "@/lib/prisma";
import { readStoredFile, resolveStoredFileAbsolutePath, storedFileContentDisposition } from "@/src/lib/stored-file";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const dynamic = "force-dynamic";

/**
 * A change request's supporting document: the employee who asked, and the
 * people who decide that kind (payroll for bank changes, HR for personal).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, capabilities, organizationId] = await Promise.all([params, getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities || !organizationId) return new Response("Not found", { status: 404 });
  const row = await prisma.employeeChangeRequest.findFirst({
    where: { id, organizationId },
    select: { kind: true, employeeId: true, requestedByUserId: true, documentStorageKey: true, documentFileName: true, documentMimeType: true },
  });
  if (!row?.documentStorageKey) return new Response("Not found", { status: 404 });
  const own = row.employeeId === capabilities.employeeId || row.requestedByUserId === capabilities.userId;
  const decider =
    row.kind === "BANK"
      ? capabilities.canAny("payroll.bank_accounts.update", "payroll.manage")
      : capabilities.canAny("people.manage");
  if (!own && !decider) return new Response("Not found", { status: 404 });
  const bytes = await readStoredFile(row.documentStorageKey, (key) => resolveStoredFileAbsolutePath(key, "change-requests"));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": row.documentMimeType ?? "application/octet-stream",
      "content-disposition": storedFileContentDisposition(row.documentFileName ?? "document", request),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
