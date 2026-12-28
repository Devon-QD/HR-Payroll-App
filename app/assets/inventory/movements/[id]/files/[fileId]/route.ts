import { prisma } from "@/lib/prisma";
import { storedFileContentDisposition } from "@/src/lib/stored-file";
import { movementIsWithin } from "@/src/modules/inventory/data/get-movements";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { readInventoryFile, resolveInventoryFileAbsolutePath } from "@/src/modules/inventory/lib/store-item-file";

export const dynamic = "force-dynamic";

/** A delivery note, invoice or other paper attached to a movement, for people who can see inventory. */
export async function GET(request: Request, context: { params: Promise<{ id: string; fileId: string }> }) {
  const { id: transactionId, fileId } = await context.params;
  const access = await getStockAccess();
  if (!access) return new Response("Not found", { status: 404 });

  const document = await prisma.inventoryTransactionDocument.findFirst({
    where: { storedFileId: fileId, transactionId, transaction: { organizationId: access.organizationId } },
    select: { id: true },
  });
  // Papers show prices, and every line: someone limited to their register's stock
  // opens them only when they may see the cost of all of it.
  const limited = access.within("inventory.view") !== null;
  if (limited && !(await movementIsWithin(access.organizationId, transactionId, access.within("inventory.cost.view")))) return new Response("Not found", { status: 404 });
  if (!document) return new Response("Not found", { status: 404 });

  const file = await prisma.storedFile.findFirst({
    where: { id: fileId, organizationId: access.organizationId, archivedAt: null },
    select: { fileName: true, mimeType: true, fileSize: true, storageKey: true },
  });
  if (!file) return new Response("Not found", { status: 404 });
  try {
    resolveInventoryFileAbsolutePath(file.storageKey);
    const bytes = await readInventoryFile(file.storageKey);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": file.mimeType || "application/octet-stream",
        "Content-Length": String(file.fileSize ?? bytes.byteLength),
        "Content-Disposition": storedFileContentDisposition(file.fileName, request),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
