import {
  listConversations,
  startConversation,
} from "@/src/modules/communication/messages/services/messages-service";
import { json, withViewer } from "@/src/modules/communication/messages/api/route-helpers";

export const dynamic = "force-dynamic";

/** The caller's own conversations. */
export async function GET(request: Request) {
  return withViewer(request, async (viewer) => json({ conversations: await listConversations(viewer) }));
}

/** Start a conversation (or reuse the existing one-to-one) with a first message. */
export async function POST(request: Request) {
  return withViewer(request, async (viewer, body) => {
    const result = await startConversation(viewer, {
      participantUserIds: body.participantUserIds,
      title: body.title,
      body: body.body,
    });
    return json(result, result.created ? 201 : 200);
  });
}
