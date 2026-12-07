import "server-only";

import { cache } from "react";

import { prisma } from "@/lib/prisma";
import {
  isClassificationKind,
  type ClassificationKind,
  type ClassificationOption,
} from "@/src/modules/assets/lib/asset-classification-lists";

/** Every classification value of the organisation (active and retired), in list order. */
export const loadClassificationOptions = cache(async function loadClassificationOptions(
  organizationId: string,
): Promise<ClassificationOption[]> {
  const rows = await prisma.assetClassification.findMany({
    where: { organizationId },
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { label: "asc" }],
    select: { id: true, kind: true, code: true, label: true, description: true, isActive: true, sortOrder: true },
  });
  return rows.flatMap((row) => (isClassificationKind(row.kind) ? [{ ...row, kind: row.kind as ClassificationKind }] : []));
});

export type ClassificationUsage = Record<string, number>;

/** How many assets use each value (setup page; organisation-wide configure_categories only). */
export async function countClassificationUse(organizationId: string): Promise<ClassificationUsage> {
  const [usage, mobility, ownership] = await Promise.all([
    prisma.asset.groupBy({ by: ["usageClassificationId"], where: { organizationId, archivedAt: null }, _count: true }),
    prisma.asset.groupBy({ by: ["mobilityClassificationId"], where: { organizationId, archivedAt: null }, _count: true }),
    prisma.asset.groupBy({ by: ["ownershipClassificationId"], where: { organizationId, archivedAt: null }, _count: true }),
  ]);
  const counts: ClassificationUsage = {};
  for (const row of usage) if (row.usageClassificationId) counts[row.usageClassificationId] = row._count;
  for (const row of mobility) if (row.mobilityClassificationId) counts[row.mobilityClassificationId] = row._count;
  for (const row of ownership) if (row.ownershipClassificationId) counts[row.ownershipClassificationId] = row._count;
  return counts;
}

export type CategoryClassificationDefaults = {
  defaultUsageClassificationId: string | null;
  defaultMobilityClassificationId: string | null;
  defaultOwnershipClassificationId: string | null;
};

/** Each category's preselected classification for new assets, by category id. */
export const loadCategoryClassificationDefaults = cache(async function loadCategoryClassificationDefaults(
  organizationId: string,
): Promise<Record<string, CategoryClassificationDefaults>> {
  const rows = await prisma.assetCategoryDefinition.findMany({
    where: { organizationId },
    select: {
      id: true,
      defaultUsageClassificationId: true,
      defaultMobilityClassificationId: true,
      defaultOwnershipClassificationId: true,
    },
  });
  return Object.fromEntries(rows.map(({ id, ...defaults }) => [id, defaults]));
});
