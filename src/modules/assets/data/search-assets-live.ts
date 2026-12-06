import { prisma } from "@/lib/prisma";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import {
  ASSET_SEARCH_MIN_LENGTH,
  ENTITY_SEARCH_LIMIT,
} from "@/src/lib/command-palette-search";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export { ASSET_SEARCH_MIN_LENGTH };

export type AssetSearchHit = {
  id: string;
  assetNumber: string;
  assetTag: string | null;
  modelName: string | null;
  manufacturer: string | null;
  status: string;
};

/**
 * Lightweight register typeahead for Cmd+K — tag, number, serial, model.
 */
export async function searchAssetsLive(
  query: string,
): Promise<AssetSearchHit[]> {
  const trimmed = query.trim();
  if (trimmed.length < ASSET_SEARCH_MIN_LENGTH) {
    return [];
  }

  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return [];
  }

  const rows = await prisma.asset.findMany({
    where: {
      AND: [await assetWhereFor("view")],
      organizationId,
      archivedAt: null,
      OR: [
        { assetNumber: { contains: trimmed, mode: "insensitive" } },
        { assetTag: { contains: trimmed, mode: "insensitive" } },
        { serialNumber: { contains: trimmed, mode: "insensitive" } },
        { modelName: { contains: trimmed, mode: "insensitive" } },
        { manufacturer: { contains: trimmed, mode: "insensitive" } },
        { computerName: { contains: trimmed, mode: "insensitive" } },
      ],
    },
    orderBy: [{ assetNumber: "asc" }],
    take: ENTITY_SEARCH_LIMIT,
    select: {
      id: true,
      assetNumber: true,
      assetTag: true,
      modelName: true,
      manufacturer: true,
      status: true,
    },
  });

  return rows;
}
