import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { serveEmployeeFileVersion } from "@/src/modules/hr/lib/serve-employee-file-version";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: {
    params: Promise<{
      id: string;
      documentId: string;
      storedFileId: string;
    }>;
  },
) {
  const { id, documentId, storedFileId } = await context.params;
  const user = await getCurrentUser();

  if (!user?.isActive) {
    return new Response("Not found", { status: 404 });
  }

  const capabilities = await getUserCapabilities();
  const canManage = capabilities?.can("people.manage");
  if (!canManage) {
    return new Response("Not found", { status: 404 });
  }

  const document = await prisma.employeeQualificationDocument.findFirst({
    where: {
      id: documentId,
      employeeId: id,
      organizationId: user.organizationId,
    },
    select: { id: true, storedFileId: true, fileName: true },
  });

  if (!document) {
    return new Response("Not found", { status: 404 });
  }

  return serveEmployeeFileVersion({
    organizationId: user.organizationId,
    currentStoredFileId: document.storedFileId,
    targetStoredFileId: storedFileId,
    userId: user.id,
    entityType: "EmployeeQualificationDocument",
    entityId: document.id,
    description: `Downloaded qualification attachment version ${document.fileName ?? storedFileId}.`,
    request,
  });
}
