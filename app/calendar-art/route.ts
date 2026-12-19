import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadCalendarArtImage, loadCalendarArtIndex } from "@/src/modules/appearance/data/get-calendar-art";
import { isCalendarArtSlot } from "@/src/modules/appearance/lib/calendar-art";

export const dynamic = "force-dynamic";

/**
 * A picture uploaded for the Who's Out calendar (`?slot=month-12&v=3`).
 * Signed-in people of the organisation only; versioned URLs cache long in
 * the browser.
 */
export async function GET(request: Request) {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return new Response("Not found", { status: 404 });
  const params = new URL(request.url).searchParams;
  const slot = params.get("slot");
  if (!isCalendarArtSlot(slot)) return new Response("Not found", { status: 404 });
  const [index, image] = await Promise.all([loadCalendarArtIndex(organizationId), loadCalendarArtImage(organizationId, slot)]);
  if (!image) return new Response("Not found", { status: 404 });
  const versioned = params.get("v") === String(index.uploads[slot]);
  return new Response(Buffer.from(image.data, "base64"), {
    headers: {
      "content-type": image.mime,
      "x-content-type-options": "nosniff",
      "cache-control": versioned ? "private, max-age=31536000, immutable" : "private, no-cache",
    },
  });
}
