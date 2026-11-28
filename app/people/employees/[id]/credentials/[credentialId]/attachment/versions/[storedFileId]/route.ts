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
      credentialId: string;
      storedFileId: string;
    }>;
  },
) {
  const { id, credentialId, storedFileId } = await context.params;
  const user = await getCurrentUser();

  if (!user?.isActive) {
    return new Response("Not found", { status: 404 });
  }

  const capabilities = await getUserCapabilities();
  const canManage = capabilities?.can("people.manage");
  if (!canManage) {
    return new Response("Not found", { status: 404 });
  }

  const credential = await prisma.employeeCredential.findFirst({
    where: {
      id: credentialId,
      employeeId: id,
      organizationId: user.organizationId,
    },
    select: { id: true, storedFileId: true, fileName: true },
  });

  if (!credential) {
    return new Response("Not found", { status: 404 });
  }

  return serveEmployeeFileVersion({
    organizationId: user.organizationId,
    currentStoredFileId: credential.storedFileId,
    targetStoredFileId: storedFileId,
    userId: user.id,
    entityType: "EmployeeCredential",
    entityId: credential.id,
    description: `Downloaded credential attachment version ${credential.fileName ?? storedFileId}.`,
    request,
  });
}
