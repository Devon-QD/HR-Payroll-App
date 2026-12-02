import { countUnreadMessages } from "@/src/modules/communication/messages/services/messages-service";
import { json, withViewer } from "@/src/modules/communication/messages/api/route-helpers";

export const dynamic = "force-dynamic";

/** Sidebar badge: unread messages (muted conversations excluded). 404 = Messages hidden. */
export async function GET(request: Request) {
  return withViewer(request, async (viewer) => json({ enabled: true, unread: await countUnreadMessages(viewer) }));
}
