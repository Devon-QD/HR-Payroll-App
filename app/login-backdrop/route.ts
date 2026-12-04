import { loadLoginBackdropSetting, resolvePublicOrganizationId } from "@/src/modules/appearance/data/get-login-backdrop";

export const dynamic = "force-dynamic";

/**
 * The sign-in page backdrop image, when the organisation uploaded one.
 * Public (the sign-in page shows it); only the image itself, nothing else
 * about the organisation. Versioned URLs (`?v=`) cache long.
 */
export async function GET(request: Request) {
  const organizationId = await resolvePublicOrganizationId();
  if (!organizationId) return new Response("Not found", { status: 404 });
  const setting = await loadLoginBackdropSetting(organizationId);
  if (!setting.image) return new Response("Not found", { status: 404 });
  const versioned = new URL(request.url).searchParams.get("v") === String(setting.version);
  return new Response(Buffer.from(setting.image.data, "base64"), {
    headers: {
      "content-type": setting.image.mime,
      "x-content-type-options": "nosniff",
      "cache-control": versioned ? "public, max-age=31536000, immutable" : "no-cache",
    },
  });
}
