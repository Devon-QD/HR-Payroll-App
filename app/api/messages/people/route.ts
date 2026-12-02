import { findMessageablePeople } from "@/src/modules/communication/messages/services/messages-service";
import { json, withViewer } from "@/src/modules/communication/messages/api/route-helpers";

export const dynamic = "force-dynamic";

/** People the caller may message (Board and former staff excluded). Names and job titles only. */
export async function GET(request: Request) {
  return withViewer(request, async (viewer) => {
    const q = new URL(request.url).searchParams.get("q") ?? "";
    return json({ people: await findMessageablePeople(viewer, { query: q, limit: 20 }) });
  });
}
