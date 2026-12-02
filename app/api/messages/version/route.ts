import { json, notFoundResponse } from "@/src/modules/communication/messages/api/route-helpers";
import { getUnifiedVersion, getUnifiedViewer } from "@/src/modules/communication/unified/data/get-unified";

export const dynamic = "force-dynamic";

function idParam(params: URLSearchParams, key: string): string | null {
  const value = params.get(key);
  return value && value.length <= 64 ? value : null;
}

/**
 * Change markers for live updates in Messages (opaque hashes, never text):
 * `list` for the whole list (direct messages and requests the caller can
 * see), `item` for the open `?conversation=<id>` or `?request=<id>`. 404
 * unless the caller may open that conversation or request — administrators
 * included — and 404 for someone with no Messages at all.
 */
export async function GET(request: Request) {
  try {
    const viewer = await getUnifiedViewer();
    if (!viewer) return notFoundResponse();
    const params = new URL(request.url).searchParams;
    const version = await getUnifiedVersion(viewer, {
      conversationId: idParam(params, "conversation"),
      requestId: idParam(params, "request"),
    });
    return version ? json(version) : notFoundResponse();
  } catch (error) {
    console.error("messages version failed:", error instanceof Error ? error.name : "unknown");
    return json({ error: "Something went wrong." }, 500);
  }
}
