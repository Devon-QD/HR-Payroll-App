import { prisma } from "@/lib/prisma";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { readInventoryFile, resolveInventoryFileAbsolutePath } from "@/src/modules/inventory/lib/store-item-file";

export const dynamic = "force-dynamic";

/** An item's photo or attached document, for people who can see inventory. */
export async function GET(request: Request, context: { params: Promise<{ id: string; fileId: string }> }) {
  const { id: itemId, fileId } = await context.params;
  const access = await getStockAccess();
  if (!access) return new Response("Not found", { status: 404 });

  const item = await prisma.inventoryItem.findFirst({
    where: { id: itemId, organizationId: access.organizationId },
    select: { categoryId: true, photoFileId: true, documents: { where: { storedFileId: fileId }, select: { id: true } } },
  });
  if (!item || !access.canFor("inventory.view", item.categoryId) || (item.photoFileId !== fileId && item.documents.length === 0)) return new Response("Not found", { status: 404 });

  const file = await prisma.storedFile.findFirst({
    where: { id: fileId, organizationId: access.organizationId, archivedAt: null },
    select: { fileName: true, mimeType: true, fileSize: true, storageKey: true },
  });
  if (!file) return new Response("Not found", { status: 404 });
  try {
    resolveInventoryFileAbsolutePath(file.storageKey);
    const bytes = await readInventoryFile(file.storageKey);
    const inline = item.photoFileId === fileId;
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType || "application/octet-stream",
        "Content-Length": String(file.fileSize ?? bytes.byteLength),
        "Content-Disposition": inline ? "inline" : storedFileContentDisposition(file.fileName, request),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
