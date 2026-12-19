import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { summarizeModelStock, type ModelStock } from "@/src/modules/assets/lib/model-stock";
import { sameModel } from "@/src/modules/assets/lib/same-model";
import { normalizeModel } from "@/src/modules/inventory/lib/fits";

const who = (e: { firstName: string; lastName: string; preferredName: string | null }) => `${e.preferredName?.trim() || e.firstName} ${e.lastName}`.trim();
const modelText = (a: { manufacturer: string | null; modelName: string | null }) => [a.manufacturer, a.modelName].filter((v) => v?.trim()).join(" ");

export type DeployModel = { anchorId: string; label: string; counts: ModelStock };

/** Every model with machines on the shelf that the viewer may assign, for the Deploy start page. */
export async function listDeployableModels(access: AssetAccess): Promise<DeployModel[]> {
  const assets = await prisma.asset.findMany({
    where: { AND: [{ organizationId: access.organizationId, archivedAt: null, modelName: { not: null } }, access.where("assign")] },
    select: { id: true, manufacturer: true, modelName: true, status: true, location: { select: { name: true } } },
    orderBy: { assetNumber: "asc" },
    take: 5000,
  });
  const groups: { anchor: (typeof assets)[number]; members: typeof assets }[] = [];
  for (const a of assets) {
    if (!normalizeModel(a.modelName)) continue;
    const g = groups.find((x) => sameModel(x.anchor, a));
    if (g) g.members.push(a);
    else groups.push({ anchor: a, members: [a] });
  }
  return groups
    .map((g) => ({
      anchorId: (g.members.find((m) => m.status === "AVAILABLE") ?? g.anchor).id,
      label: modelText(g.anchor),
      counts: summarizeModelStock(g.members.map((m) => ({ status: m.status, place: m.location?.name ?? null }))),
    }))
    .filter((m) => m.counts.inStore > 0)
    .sort((a, b) => a.label.localeCompare(b.label));
}

export type DeployRow = {
  id: string;
  assetNumber: string;
  serialNumber: string | null;
  place: string | null;
  departmentId: string | null;
  /** Set aside for someone: only they may receive it. */
  keptFor: { id: string; name: string } | null;
};

export type DeployView = { label: string; rows: DeployRow[]; counts: ModelStock };

/**
 * The shelf machines of one model (the model of `anchorId`) that the viewer
 * may assign. Paired children move with their parent, so only top-level
 * machines are listed.
 */
export async function getDeployView(access: AssetAccess, anchorId: string): Promise<DeployView | null> {
  const anchor = await prisma.asset.findFirst({
    where: { AND: [{ id: anchorId, organizationId: access.organizationId, archivedAt: null }, access.where("view")] },
    select: { manufacturer: true, modelName: true },
  });
  if (!anchor || !normalizeModel(anchor.modelName)) return null;
  const candidates = await prisma.asset.findMany({
    where: { AND: [{ organizationId: access.organizationId, archivedAt: null, modelName: { not: null } }, access.where("assign")] },
    select: {
      id: true,
      assetNumber: true,
      serialNumber: true,
      status: true,
      manufacturer: true,
      modelName: true,
      parentAssetId: true,
      assignedEmployeeId: true,
      responsibleDepartmentId: true,
      location: { select: { name: true } },
      setAsideFor: { select: { id: true, firstName: true, lastName: true, preferredName: true } },
    },
    orderBy: { assetNumber: "asc" },
    take: 5000,
  });
  const same = candidates.filter((c) => sameModel(anchor, c));
  const rows = same
    .filter((a) => a.status === "AVAILABLE" && !a.assignedEmployeeId && !a.parentAssetId)
    .map((a) => ({
      id: a.id,
      assetNumber: a.assetNumber,
      serialNumber: a.serialNumber,
      place: a.location?.name ?? null,
      departmentId: a.responsibleDepartmentId,
      keptFor: a.setAsideFor ? { id: a.setAsideFor.id, name: who(a.setAsideFor) } : null,
    }));
  return {
    label: modelText(anchor),
    rows,
    counts: summarizeModelStock(same.map((a) => ({ status: a.status, place: a.location?.name ?? null }))),
  };
}
