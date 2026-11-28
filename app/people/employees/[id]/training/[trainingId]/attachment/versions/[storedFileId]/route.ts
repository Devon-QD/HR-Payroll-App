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
      trainingId: string;
      storedFileId: string;
    }>;
  },
) {
  const { id, trainingId, storedFileId } = await context.params;
  const user = await getCurrentUser();

  if (!user?.isActive) {
    return new Response("Not found", { status: 404 });
  }

  const capabilities = await getUserCapabilities();
  const canManage = capabilities?.can("people.manage");
  if (!canManage) {
    return new Response("Not found", { status: 404 });
  }

  const record = await prisma.employeeTrainingRecord.findFirst({
    where: {
      id: trainingId,
      employeeId: id,
      organizationId: user.organizationId,
    },
    select: { id: true, storedFileId: true, fileName: true },
  });

  if (!record) {
    return new Response("Not found", { status: 404 });
  }

  return serveEmployeeFileVersion({
    organizationId: user.organizationId,
    currentStoredFileId: record.storedFileId,
    targetStoredFileId: storedFileId,
    userId: user.id,
    entityType: "EmployeeTrainingRecord",
    entityId: record.id,
    description: `Downloaded training attachment version ${record.fileName ?? storedFileId}.`,
    request,
  });
}
