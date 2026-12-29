import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { effectiveGroupId, grantsForAction, groupWhere, noGroupWhere, NO_ASSET_WHERE } from "@/src/modules/assets/authz/asset-scope";

/** The address value for assets no register holds yet. */
export const NO_REGISTER = "none";

export type AssetRegisterTab = { id: string; code: string | null; name: string; description: string | null; count: number };

export type AssetRegisters = {
  tabs: AssetRegisterTab[];
  /** The register open now; null = everything the viewer may see. */
  current: AssetRegisterTab | null;
  /** Filter for the open register, to AND into register queries. */
  where: Prisma.AssetWhereInput | null;
  /** The viewer sees the whole organisation's assets. */
  seesAll: boolean;
  /** Every asset they may see, whichever register holds it. */
  total: number;
};

/** Filter for one register (or for the assets in none). */
export function registerWhere(access: Pick<AssetAccess, "groups">, registerId: string): Prisma.AssetWhereInput {
  if (registerId === NO_REGISTER) return noGroupWhere(access.groups);
  return groupWhere([registerId], access.groups) ?? NO_ASSET_WHERE;
}

/**
 * The registers this viewer may open, with how many of its assets they may
 * see. Someone with one register goes straight to it.
 */
export async function getAssetRegisters(access: AssetAccess, picked: string | undefined): Promise<AssetRegisters> {
  const [groups, counts] = await Promise.all([
    prisma.assetManagementGroup.findMany({
      where: { organizationId: access.organizationId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, code: true, name: true, description: true },
    }),
    prisma.asset.groupBy({
      by: ["categoryDefinitionId", "category"],
      where: { AND: [{ organizationId: access.organizationId, archivedAt: null }, access.where("view")] },
      _count: { _all: true },
    }),
  ]);
  const active = new Set(groups.map((group) => group.id));
  const total = new Map<string, number>();
  for (const row of counts) {
    const groupId = effectiveGroupId({ ...row, locationId: null, responsibleDepartmentId: null }, access.groups) ?? NO_REGISTER;
    total.set(groupId, (total.get(groupId) ?? 0) + row._count._all);
  }
  const seesAll = access.canEverywhere("view");
  const named = new Set(grantsForAction(access.grants, "view").flatMap((grant) => grant.managementGroupIds));
  const tabs: AssetRegisterTab[] = groups
    .filter((group) => seesAll || named.has(group.id) || (total.get(group.id) ?? 0) > 0)
    .map((group) => ({ ...group, count: total.get(group.id) ?? 0 }));
  const loose = total.get(NO_REGISTER) ?? 0;
  if (tabs.length > 0 && loose > 0) {
    tabs.push({ id: NO_REGISTER, code: null, name: "Not in a register", description: "Their category has no group yet. Choose one in Setup.", count: loose });
  }
  // A retired group's assets stay under Everything, so one tab must not hide them.
  const hidden = [...total].some(([groupId, count]) => groupId !== NO_REGISTER && !active.has(groupId) && count > 0);
  const current = tabs.find((tab) => tab.id === picked) ?? (!seesAll && !hidden && tabs.length === 1 ? tabs[0] : null);
  return { tabs, current, where: current ? registerWhere(access, current.id) : null, seesAll, total: [...total.values()].reduce((sum, count) => sum + count, 0) };
}
