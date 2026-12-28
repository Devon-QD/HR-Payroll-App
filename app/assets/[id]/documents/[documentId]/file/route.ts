import { prisma } from "@/lib/prisma";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import {
  readAssetDocumentFile,
  resolveAssetDocumentAbsolutePath,
} from "@/src/modules/assets/lib/store-asset-document";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: {
    params: Promise<{
      id: string;
      documentId: string;
    }>;
  },
) {
  const { id: assetId, documentId } = await context.params;

  if (!(await isFeatureEnabled("assets"))) {
    return new Response("Not found", { status: 404 });
  }

  const user = await getCurrentUser();
  if (!user?.isActive) {
    return new Response("Not found", { status: 404 });
  }

  // Attachments follow the asset's scope: out of scope is "not found".
  const access = await getAssetAccess();
  if (!access?.can("view")) {
    return new Response("Not found", { status: 404 });
  }

  const document = await prisma.assetDocument.findFirst({
    where: {
      id: documentId,
      assetId,
      organizationId: user.organizationId,
      asset: { AND: [{ archivedAt: null }, access.where("view")] },
      // A receipt says what the asset cost.
      OR: [{ kind: { not: "RECEIPT" } }, { asset: access.where("view_cost") }],
    },
    select: {
      storedFile: {
        select: {
          fileName: true,
          mimeType: true,
          fileSize: true,
          storageKey: true,
          archivedAt: true,
        },
      },
    },
  });

  if (!document?.storedFile || document.storedFile.archivedAt) {
    return new Response("Not found", { status: 404 });
  }

  try {
    try {
      resolveAssetDocumentAbsolutePath(document.storedFile.storageKey);
    } catch {
      return new Response("Not found", { status: 404 });
    }

    const bytes = await readAssetDocumentFile(document.storedFile.storageKey);

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type":
          document.storedFile.mimeType || "application/octet-stream",
        "Content-Length": String(
          document.storedFile.fileSize ?? bytes.byteLength,
        ),
        "Content-Disposition": storedFileContentDisposition(
          document.storedFile.fileName,
          request,
        ),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("File missing", { status: 404 });
  }
}
