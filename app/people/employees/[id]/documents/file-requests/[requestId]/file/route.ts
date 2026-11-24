import { readFile } from "node:fs/promises";

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { resolveEmployeeFileAttachmentAbsolutePath } from "@/src/modules/hr/lib/store-employee-file-attachment";

export const dynamic = "force-dynamic";

export async function GET(
  httpRequest: Request,
  context: {
    params: Promise<{
      id: string;
      requestId: string;
    }>;
  },
) {
  const { id, requestId } = await context.params;
  const user = await getCurrentUser();

  if (!user?.isActive) {
    return new Response("Not found", { status: 404 });
  }

  const capabilities = await getUserCapabilities();
  const fileRequest = await prisma.employeeFileUpdateRequest.findFirst({
    where: {
      id: requestId,
      employeeId: id,
      organizationId: user.organizationId,
    },
    select: {
      fileName: true,
      storageKey: true,
      mimeType: true,
      fileSize: true,
      requestedByUserId: true,
    },
  });

  if (!fileRequest?.storageKey || !fileRequest.fileName) {
    return new Response("Not found", { status: 404 });
  }

  const canManage = capabilities?.can("people.manage");
  const isOwner =
    capabilities?.can("people.profile.view_own") &&
    (user.employeeId === id || user.id === fileRequest.requestedByUserId);

  if (!canManage && !isOwner) {
    return new Response("Not found", { status: 404 });
  }

  try {
    let absolutePath: string;
    try {
      absolutePath = resolveEmployeeFileAttachmentAbsolutePath(
        fileRequest.storageKey,
      );
    } catch {
      return new Response("Not found", { status: 404 });
    }
    const bytes = await readFile(absolutePath);

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": fileRequest.mimeType || "application/octet-stream",
        "Content-Length": String(fileRequest.fileSize ?? bytes.byteLength),
        "Content-Disposition": storedFileContentDisposition(
          fileRequest.fileName,
          httpRequest,
        ),
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new Response("File missing", { status: 404 });
  }
}
