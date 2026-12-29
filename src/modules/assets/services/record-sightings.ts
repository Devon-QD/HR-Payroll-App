import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";

export type SightingActor = { userId: string; organizationId: string; audit: AuditRequestMetadata };

/** One asset, where it is recorded. Access is checked by the caller. */
export async function recordSeen(by: SightingActor, asset: { id: string; locationId: string | null }): Promise<void> {
  await prisma.assetSighting.create({ data: { organizationId: by.organizationId, assetId: asset.id, locationId: asset.locationId, seenByUserId: by.userId } });
}

/**
 * A place was checked: what was seen there, and what turned up from somewhere
 * else and now belongs there. All or nothing. Access is checked by the caller.
 */
export async function recordPlaceCheck(
  by: SightingActor,
  place: { id: string; name: string },
  input: { seen: readonly { id: string; locationId: string }[]; move: readonly { id: string; assetNumber: string; locationId: string | null }[] },
): Promise<{ seen: number; moved: number }> {
  return prisma.$transaction(async (tx) => {
    await noteAssetMove(tx, by.userId, "EDIT");
    for (const asset of input.move) {
      // Only while it is still where the screen said, and given to nobody.
      const claimed = await tx.asset.updateMany({
        where: { id: asset.id, organizationId: by.organizationId, locationId: asset.locationId, status: { not: "ASSIGNED" } },
        data: { locationId: place.id },
      });
      if (claimed.count !== 1) throw new PlaceCheckChanged(asset.assetNumber);
    }
    await tx.assetSighting.createMany({
      data: [...input.seen, ...input.move.map((asset) => ({ id: asset.id, locationId: place.id }))].map((asset) => ({
        organizationId: by.organizationId,
        assetId: asset.id,
        locationId: asset.locationId,
        seenByUserId: by.userId,
      })),
    });
    if (input.move.length) {
      await tx.auditEvent.createMany({
        data: input.move.map((asset) => ({
          ...by.audit,
          userId: by.userId,
          organizationId: by.organizationId,
          moduleKey: "assets",
          action: "ASSET_UPDATED",
          entityType: "Asset",
          entityId: asset.id,
          description: `Found ${asset.assetNumber} at ${place.name} and moved it there.`,
          oldValues: { locationId: asset.locationId },
          newValues: { locationId: place.id },
        })),
      });
    }
    return { seen: input.seen.length + input.move.length, moved: input.move.length };
  });
}

export class PlaceCheckChanged extends Error {
  constructor(readonly assetNumber: string) {
    super(`${assetNumber} changed`);
  }
}
