import "server-only";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import { loadDisposals } from "@/src/modules/assets/data/get-disposals";
import { lifetimes, type CurrentAsset, type EndedAsset, type Lifetimes } from "@/src/modules/assets/lib/asset-lifetime";
import { isAssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { equipmentTypeOf } from "@/src/modules/inventory/lib/issue-chain";

const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/** How long each kind of asset lasts, and what is likely next. Only the assets the viewer may report on. */
export async function getAssetLifetimes(): Promise<Lifetimes> {
  const today = todayIsoDate();
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) return lifetimes([], [], today);
  const assets = await prisma.asset.findMany({
    where: { AND: [{ organizationId, archivedAt: null }, await assetWhereFor("report")] },
    select: {
      id: true,
      assetNumber: true,
      manufacturer: true,
      modelName: true,
      description: true,
      status: true,
      assetType: true,
      categoryDefinitionId: true,
      categoryDefinition: { select: { name: true } },
      purchaseDate: true,
      receivedDate: true,
      currencyCode: true,
      responsibleDepartment: { select: { id: true, name: true } },
      assignedEmployee: { select: { firstName: true, lastName: true, preferredName: true, employeeNumber: true, department: { select: { id: true, name: true } } } },
    },
  });
  const disposals = await loadDisposals(organizationId, assets);
  const ended: EndedAsset[] = [];
  const current: CurrentAsset[] = [];
  for (const a of assets) {
    const name = [a.manufacturer, a.modelName].filter(Boolean).join(" ") || a.description;
    const base = {
      id: a.id,
      label: name ? `${a.assetNumber} · ${name}` : a.assetNumber,
      kind: equipmentTypeOf({ categoryId: a.categoryDefinitionId, categoryName: a.categoryDefinition?.name ?? null, assetType: a.assetType }),
      // Received, else bought. The day it was typed in is not a start.
      start: iso(a.receivedDate ?? a.purchaseDate),
    };
    const group = (d: { id: string; name: string } | null | undefined) => (d ? { key: d.id, label: d.name } : null);
    if (isAssetDisposalStatus(a.status)) {
      const d = disposals.get(a.id);
      ended.push({ ...base, department: group(d?.department ?? a.responsibleDepartment), status: a.status, end: d?.on ?? null, reason: d?.reason ?? null, proceeds: d?.proceeds ?? null, currency: d?.currency ?? a.currencyCode });
    } else {
      current.push({ ...base, department: group(a.assignedEmployee?.department ?? a.responsibleDepartment), holder: a.assignedEmployee ? employeeDisplayName(a.assignedEmployee) : null });
    }
  }
  return lifetimes(ended, current, today);
}
