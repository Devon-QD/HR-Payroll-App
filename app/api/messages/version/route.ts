import { getMessagesVersion } from "@/src/modules/communication/messages/services/messages-service";
import { json, notFoundResponse, withViewer } from "@/src/modules/communication/messages/api/route-helpers";

export const dynamic = "force-dynamic";

/**
 * Change markers for live updates (opaque hashes, never text). With
 * `?conversation=<id>`, 404 unless the caller is a current participant.
 */
export async function GET(request: Request) {
  return withViewer(request, async (viewer) => {
    const id = new URL(request.url).searchParams.get("conversation");
    const version = await getMessagesVersion(viewer, id && id.length <= 64 ? id : null);
    if (id && !version?.conversation) return notFoundResponse();
    return version ? json(version) : notFoundResponse();
  });
}
