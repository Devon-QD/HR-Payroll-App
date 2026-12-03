import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ORG_LOGO_SETTING_CODE, parseOrgLogoSetting } from "@/src/modules/appearance/lib/org-logo";

export const dynamic = "force-dynamic";

/**
 * The organisation logo. Public (the sign-in page shows it); it is the same
 * image the organisation shows everyone. Versioned URLs (`?v=`) cache long.
 */
export async function GET(request: Request) {
  const organizationId =
    (await getSessionOrganizationId()) ??
    (
      await prisma.organization.findFirst({
        where: { isActive: true, archivedAt: null },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      })
    )?.id;
  if (!organizationId) return new Response("Not found", { status: 404 });
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: ORG_LOGO_SETTING_CODE } },
    select: { value: true },
  });
  const logo = parseOrgLogoSetting(row?.value);
  if (!logo) return new Response("Not found", { status: 404 });
  const versioned = new URL(request.url).searchParams.get("v") === String(logo.version);
  return new Response(Buffer.from(logo.data, "base64"), {
    headers: {
      "content-type": logo.mime,
      "x-content-type-options": "nosniff",
      "cache-control": versioned ? "public, max-age=31536000, immutable" : "no-cache",
    },
  });
}
