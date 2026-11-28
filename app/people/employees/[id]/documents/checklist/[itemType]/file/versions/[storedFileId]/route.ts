import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import {
  EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES,
  type EmployeeFileChecklistItemType,
} from "@/src/modules/hr/lib/employee-file-checklist";
import { serveEmployeeFileVersion } from "@/src/modules/hr/lib/serve-employee-file-version";

export const dynamic = "force-dynamic";

function parseItemType(value: string): EmployeeFileChecklistItemType | null {
  return EMPLOYEE_FILE_CHECKLIST_ITEM_TYPES.includes(
    value as EmployeeFileChecklistItemType,
  )
    ? (value as EmployeeFileChecklistItemType)
    : null;
}

export async function GET(
  request: Request,
  context: {
    params: Promise<{
      id: string;
      itemType: string;
      storedFileId: string;
    }>;
  },
) {
  const { id, itemType: itemTypeRaw, storedFileId } = await context.params;
  const itemType = parseItemType(itemTypeRaw);
  const user = await getCurrentUser();

  if (!user?.isActive || !itemType) {
    return new Response("Not found", { status: 404 });
  }

  const capabilities = await getUserCapabilities();
  const canManage = capabilities?.can("people.manage");
  if (!canManage) {
    return new Response("Not found", { status: 404 });
  }

  const item = await prisma.employeeFileChecklistItem.findUnique({
    where: {
      employeeId_itemType: {
        employeeId: id,
        itemType,
      },
    },
    select: {
      id: true,
      storedFileId: true,
      fileName: true,
      organizationId: true,
    },
  });

  if (!item || item.organizationId !== user.organizationId) {
    return new Response("Not found", { status: 404 });
  }

  return serveEmployeeFileVersion({
    organizationId: user.organizationId,
    currentStoredFileId: item.storedFileId,
    targetStoredFileId: storedFileId,
    userId: user.id,
    entityType: "EmployeeFileChecklistItem",
    entityId: item.id,
    description: `Downloaded checklist attachment version ${item.fileName ?? storedFileId}.`,
    request,
  });
}
