import { deleteOwnMessage } from "@/src/modules/communication/messages/services/messages-service";
import { json, withViewer } from "@/src/modules/communication/messages/api/route-helpers";

export const dynamic = "force-dynamic";

/** Delete your own message, at any time (a "Message deleted" tombstone remains). */
export async function DELETE(request: Request, context: { params: Promise<{ id: string; messageId: string }> }) {
  const { id, messageId } = await context.params;
  return withViewer(request, async (viewer) => {
    await deleteOwnMessage(viewer, id, messageId);
    return json({ ok: true });
  });
}
