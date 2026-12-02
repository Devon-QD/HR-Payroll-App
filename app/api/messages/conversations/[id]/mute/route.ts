import { setConversationMuted } from "@/src/modules/communication/messages/services/messages-service";
import { json, withViewer } from "@/src/modules/communication/messages/api/route-helpers";

export const dynamic = "force-dynamic";

/** Mute: no "new message" notifications and no sidebar count for this conversation. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withViewer(request, async (viewer, body) => {
    await setConversationMuted(viewer, id, body.muted === true);
    return json({ ok: true, muted: body.muted === true });
  });
}
