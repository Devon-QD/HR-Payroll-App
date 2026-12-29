import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { ConcurrentChangeError } from "@/src/lib/db-concurrency";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { lockAssetCustody } from "@/src/modules/assets/lib/asset-custody";
import { listChildAssets } from "@/src/modules/assets/lib/asset-kit";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";
import { assignAssetCustody, scopedAssetWhere } from "@/src/modules/assets/services/assign-asset";
import { openRepair, OUT_FOR_REPAIR } from "@/src/modules/assets/services/repairs";

export type MoveAssetInput = { organizationId: string; actorUserId: string; access: AssetAccess; assetId: string; locationId: string; on: Date; audit: AuditRequestMetadata };
export type MoveAssetResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * Put an asset, and what is paired with it, somewhere else. Whoever has it
 * keeps it; what an office has goes to the new office, as a hand-over.
 */
export async function moveAsset(input: MoveAssetInput): Promise<MoveAssetResult> {
  const { organizationId, access, assetId, locationId } = input;
  const asset = await prisma.asset.findFirst({ where: scopedAssetWhere(access, "edit", assetId, organizationId) });
  if (!asset) return { ok: false, message: "We couldn't find this asset. It may have been deleted. Refresh the page." };
  if (asset.parentAssetId) return { ok: false, message: "This item is paired with another one. Move that one, and this moves with it." };
  if (["RETIRED", "LOST", "STOLEN"].includes(asset.status)) return { ok: false, message: "This asset is no longer in use, so it cannot be moved." };
  if (await openRepair(prisma, asset.id)) return { ok: false, message: OUT_FOR_REPAIR };
  const place = await prisma.location.findFirst({ where: { id: locationId, organizationId, status: "ACTIVE" }, select: { id: true, name: true } });
  if (!place) return { ok: false, message: "We couldn't find the place you chose. It may have been removed. Refresh the page and choose again." };
  if (asset.locationId === place.id) return { ok: false, message: `${asset.assetNumber} is already at ${place.name}.` };

  const children = await listChildAssets(prisma, asset.id, organizationId);
  const moving = await prisma.asset.findMany({
    where: { id: { in: [asset.id, ...children.map((child) => child.id)] }, organizationId },
    select: { id: true, assetNumber: true, category: true, locationId: true, categoryDefinitionId: true, responsibleDepartmentId: true },
  });
  if (moving.some((row) => !access.canMove("edit", row, { ...row, locationId: place.id }))) return { ok: false, message: "Your asset access does not cover that place. Choose another one." };

  const open = await prisma.assetAssignment.findFirst({ where: { assetId: asset.id, organizationId, returnedAt: null }, select: { employeeId: true, locationId: true } });
  if (open?.locationId && !open.employeeId) {
    const given = await assignAssetCustody({
      organizationId, access, actorUserId: input.actorUserId, assetId, assigneeKind: "location", employeeId: null, locationId: place.id, notes: null,
      conditionAtIssue: asset.condition, assignedAt: input.on, originalAssignedOn: null, originalAssignedPrecision: null, expectedReturnAt: null, previousReturnedAt: null, assignmentType: "TRANSFER", audit: input.audit,
    });
    return given.ok ? { ok: true, message: `${asset.assetNumber} moved to ${place.name}.` } : given;
  }

  try {
    await prisma.$transaction(async (tx) => {
      await noteAssetMove(tx, input.actorUserId, "EDIT");
      await lockAssetCustody(tx, asset);
      await tx.asset.updateMany({ where: { id: { in: moving.map((row) => row.id) }, organizationId }, data: { locationId: place.id } });
      await tx.auditEvent.createMany({
        data: moving.map((row) => ({
          ...input.audit, userId: input.actorUserId, organizationId, moduleKey: "assets", action: "ASSET_UPDATED", entityType: "Asset", entityId: row.id,
          description: `Moved ${row.assetNumber} to ${place.name}.`, oldValues: { locationId: row.locationId }, newValues: { locationId: place.id },
        })),
      });
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) return { ok: false, message: error.message };
    throw error;
  }
  return { ok: true, message: `${asset.assetNumber} moved to ${place.name}${moving.length > 1 ? `, with ${moving.length - 1} paired item${moving.length === 2 ? "" : "s"}` : ""}.` };
}
