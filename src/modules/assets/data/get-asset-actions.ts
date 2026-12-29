import "server-only";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { canMaintain } from "@/src/modules/assets/authz/maintain";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { getAssetAssignOptions, type AssetFormOptions } from "@/src/modules/assets/data/get-assets";
import { getVehicle, type VehicleView } from "@/src/modules/assets/data/get-odometer";
import { getAssetRepair, type RepairView } from "@/src/modules/assets/data/get-repairs";
import type { AssetActionFacts } from "@/src/modules/assets/lib/asset-actions";
import { listSupplierNames } from "@/src/modules/inventory/services/supplier-link";

export type AssetActionsData = AssetActionFacts & {
  assetId: string;
  assetNumber: string;
  condition: string;
  employeeId: string | null;
  /** Where it is recorded, also while a person has it. */
  place: { id: string; name: string } | null;
  pairedCount: number;
  repair: RepairView;
  /** Odometer and next service; null for anything that is not driven. */
  vehicle: VehicleView | null;
  showsCost: boolean;
  /** May say it was seen today. */
  canMarkSeen: boolean;
  suppliers: string[];
  /** Places to choose from; null for someone who may only look. */
  options: AssetFormOptions | null;
  today: string;
  /** Changes whenever the asset does: a window opened before that closes. */
  stamp: string;
};

/** Everything the shared actions need for one asset, and its repair for those who may only look; null when it is not theirs to see. */
export async function getAssetActions(access: AssetAccess, id: string): Promise<AssetActionsData | null> {
  const organizationId = access.organizationId;
  const asset = await prisma.asset.findFirst({
    where: { AND: [{ id, organizationId, archivedAt: null }, access.where("view")] },
    select: {
      id: true, assetNumber: true, status: true, condition: true, category: true, categoryDefinitionId: true, locationId: true, responsibleDepartmentId: true, assignedEmployeeId: true, parentAssetId: true, updatedAt: true, attributes: true,
      location: { select: { id: true, name: true } },
      assignments: { where: { returnedAt: null }, select: { id: true }, take: 1 },
      _count: { select: { childAssets: { where: { archivedAt: null } } } },
    },
  });
  if (!asset) return null;
  const edits = access.canOn("edit", asset);
  const can = { give: access.canOn("assign", asset), move: edits, repair: canMaintain(access, asset) };
  const [repair, suppliers, options, vehicle] = await Promise.all([getAssetRepair(organizationId, id), can.repair ? listSupplierNames(organizationId) : Promise.resolve([]), can.give || edits ? getAssetAssignOptions() : Promise.resolve(null), getVehicle(asset, todayIsoDate())]);
  return {
    assetId: asset.id,
    assetNumber: asset.assetNumber,
    status: asset.status,
    condition: asset.condition,
    // A stored location alone (in stock there) is not someone having it.
    held: asset.assignments.length > 0 || Boolean(asset.assignedEmployeeId) || asset.status === "ASSIGNED",
    paired: Boolean(asset.parentAssetId),
    atRepairer: repair.open !== null,
    driven: vehicle !== null,
    vehicle,
    can,
    employeeId: asset.assignedEmployeeId,
    place: asset.location,
    pairedCount: asset._count.childAssets,
    repair,
    showsCost: access.canOn("view_cost", asset),
    canMarkSeen: (edits || access.canOn("verify", asset)) && !["RETIRED", "LOST", "STOLEN"].includes(asset.status),
    suppliers,
    options,
    today: todayIsoDate(),
    stamp: `${asset.updatedAt.getTime()}-${asset.assignments[0]?.id ?? ""}`,
  };
}
