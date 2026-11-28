import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { normalizeAssetLookupQuery } from "@/src/modules/assets/lib/asset-lookup";

export type AssetLookupMatch = {
  id: string;
  assetNumber: string;
  assetTag: string | null;
};

/**
 * Resolve a scanned/typed tag or asset number within the session org.
 * Prefers exact assetTag match, then exact assetNumber (case-insensitive).
 */
export const findAssetByLookupQuery = cache(async function findAssetByLookupQuery(
  rawQuery: string | null | undefined,
): Promise<AssetLookupMatch | null> {
  const q = normalizeAssetLookupQuery(rawQuery);
  if (!q) return null;

  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;

  const byTag = await prisma.asset.findFirst({
    where: {
      organizationId,
      archivedAt: null,
      assetTag: { equals: q, mode: "insensitive" },
    },
    select: { id: true, assetNumber: true, assetTag: true },
  });

  if (byTag) return byTag;

  return prisma.asset.findFirst({
    where: {
      organizationId,
      archivedAt: null,
      assetNumber: { equals: q, mode: "insensitive" },
    },
    select: { id: true, assetNumber: true, assetTag: true },
  });
});
