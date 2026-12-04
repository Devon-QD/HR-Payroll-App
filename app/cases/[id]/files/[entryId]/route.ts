import { prisma } from "@/lib/prisma";
import { readStoredFile, resolveStoredFileAbsolutePath, storedFileContentDisposition } from "@/src/lib/stored-file";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { canManageCases } from "@/src/modules/cases/data/get-cases";
import { caseRole, type CaseType } from "@/src/modules/cases/lib/case-rules";

export const dynamic = "force-dynamic";

/** A case document: HR with case access (not a party), or the employee when it was shared with them. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; entryId: string }> }) {
  const [{ id, entryId }, capabilities, organizationId] = await Promise.all([params, getUserCapabilities(), getSessionOrganizationId()]);
  if (!capabilities || !organizationId) return new Response("Not found", { status: 404 });
  const entry = await prisma.employeeCaseEntry.findFirst({
    where: { id: entryId, caseId: id, case: { organizationId, deletedAt: null } },
    select: {
      fileStorageKey: true,
      fileName: true,
      fileMimeType: true,
      sharedWithEmployee: true,
      case: { select: { type: true, employeeId: true, respondentEmployeeId: true, employeeNotifiedAt: true } },
    },
  });
  if (!entry?.fileStorageKey) return new Response("Not found", { status: 404 });
  const role = caseRole(
    {
      type: entry.case.type as CaseType,
      employeeId: entry.case.employeeId,
      respondentEmployeeId: entry.case.respondentEmployeeId,
      employeeNotifiedAt: entry.case.employeeNotifiedAt?.toISOString() ?? null,
    },
    { employeeId: capabilities.employeeId, canManage: canManageCases(capabilities) },
  );
  if (!role || (role === "employee" && !entry.sharedWithEmployee)) return new Response("Not found", { status: 404 });
  const bytes = await readStoredFile(entry.fileStorageKey, (key) => resolveStoredFileAbsolutePath(key, "cases"));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": entry.fileMimeType ?? "application/octet-stream",
      "content-disposition": storedFileContentDisposition(entry.fileName ?? "document", request),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
