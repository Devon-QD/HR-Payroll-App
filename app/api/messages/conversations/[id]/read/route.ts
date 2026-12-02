import { markConversationRead } from "@/src/modules/communication/messages/services/messages-service";
import { json, withViewer } from "@/src/modules/communication/messages/api/route-helpers";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return withViewer(request, async (viewer) => {
    await markConversationRead(viewer, id);
    return json({ ok: true });
  });
}
