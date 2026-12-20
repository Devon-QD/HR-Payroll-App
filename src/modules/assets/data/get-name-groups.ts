import "server-only";

import { prisma } from "@/lib/prisma";
import { findNameGroups, type NameGroup } from "@/src/modules/assets/lib/name-groups";

/** Groups someone said are different names (Model names → These are different). */
export const NAMES_KEPT_APART_SETTING_CODE = "assets.modelNames.keptApart";

export async function loadKeptApart(organizationId: string): Promise<string[]> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: NAMES_KEPT_APART_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return row?.status === "ACTIVE" && Array.isArray(row.value) ? row.value.filter((v): v is string => typeof v === "string") : [];
}

/**
 * Makes and models written more than one way across the whole register
 * (archived machines too: they share the names), less those kept apart.
 */
export async function getNameGroups(organizationId: string): Promise<{ makes: NameGroup[]; models: NameGroup[] }> {
  const [rows, keptApart] = await Promise.all([
    prisma.asset.groupBy({
      by: ["manufacturer", "modelName"],
      where: { organizationId, OR: [{ manufacturer: { not: null } }, { modelName: { not: null } }] },
      _count: { _all: true },
    }),
    loadKeptApart(organizationId),
  ]);
  return findNameGroups(
    rows.map((r) => ({ manufacturer: r.manufacturer, modelName: r.modelName, count: r._count._all })),
    new Set(keptApart),
  );
}
