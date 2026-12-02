import {
  deleteConversation,
  getConversation,
} from "@/src/modules/communication/messages/services/messages-service";
import { json, notFoundResponse, withViewer } from "@/src/modules/communication/messages/api/route-helpers";

export const dynamic = "force-dynamic";

/** One conversation, for its current participants only (everyone else: 404). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withViewer(request, async (viewer) => {
    const conversation = await getConversation(viewer, id);
    return conversation ? json({ conversation }) : notFoundResponse();
  });
}

/**
 * Delete the conversation for the caller only (the others keep theirs).
 * When nobody is left, it is erased with its messages and data key.
 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withViewer(request, async (viewer) => json({ ok: true, ...(await deleteConversation(viewer, id)) }));
}
