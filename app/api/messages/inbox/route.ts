import { json, notFoundResponse } from "@/src/modules/communication/messages/api/route-helpers";
import { getUnifiedViewer, listUnifiedRows } from "@/src/modules/communication/unified/data/get-unified";

export const dynamic = "force-dynamic";

/**
 * The Messages list: the caller's conversations (participant-only) and the
 * requests they asked or may handle (desk and confidential rules applied on
 * the server). Previews come from the caller's own conversations only.
 */
export async function GET() {
  try {
    const viewer = await getUnifiedViewer();
    if (!viewer) return notFoundResponse();
    return json({ rows: await listUnifiedRows(viewer) });
  } catch (error) {
    console.error("messages inbox failed:", error instanceof Error ? error.name : "unknown");
    return json({ error: "Something went wrong." }, 500);
  }
}
