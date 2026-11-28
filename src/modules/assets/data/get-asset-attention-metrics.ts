import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { warrantyFilterCutoff } from "@/src/modules/assets/lib/asset-enums";

export type AssetAttentionMetrics = {
  /** Status AVAILABLE — pool ready to assign. */
  availableCount: number;
  /** Status ASSIGNED — currently in custody. */
  assignedCount: number;
  /** Status IN_REPAIR. */
  inRepairCount: number;
  /**
   * Active warranties ending within 90 days (matches `/assets?warranty=90`).
   * Excludes already-expired rows (use register `warranty=expired` for those).
   */
  warrantyWithin90Count: number;
  /**
   * Open assignments with AssetAssignment.expectedReturnAt before today (UTC).
   * Matches `/assets?loan=overdue`. Written on LOAN assign; jobs/Needs you use the same field.
   */
  overdueLoanCount: number;
};

const EMPTY_METRICS: AssetAttentionMetrics = {
  availableCount: 0,
  assignedCount: 0,
  inRepairCount: 0,
  warrantyWithin90Count: 0,
  overdueLoanCount: 0,
};

/**
 * Real register attention counts for the Assets hub and operational home.
 * Org-scoped; archived assets excluded. No placeholder numbers.
 */
export const getAssetAttentionMetrics = cache(
  async function getAssetAttentionMetrics(): Promise<AssetAttentionMetrics> {
    const organizationId = await getSessionOrganizationId();
    if (!organizationId) {
      return EMPTY_METRICS;
    }

    const base = {
      organizationId,
      archivedAt: null,
    } as const;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayUtc = new Date();
    todayUtc.setUTCHours(0, 0, 0, 0);
    const warrantyCutoff = warrantyFilterCutoff(90, today);

    // One groupBy for status tallies instead of three separate COUNT queries.
    const [statusGroups, warrantyWithin90Count, overdueLoanCount] =
      await Promise.all([
        prisma.asset.groupBy({
          by: ["status"],
          where: {
            ...base,
            status: { in: ["AVAILABLE", "ASSIGNED", "IN_REPAIR"] },
          },
          _count: { _all: true },
        }),
        prisma.asset.count({
          where: {
            ...base,
            warrantyEndsOn: {
              not: null,
              gte: today,
              lte: warrantyCutoff,
            },
          },
        }),
        prisma.assetAssignment.count({
          where: {
            organizationId,
            returnedAt: null,
            expectedReturnAt: { not: null, lt: todayUtc },
            asset: { archivedAt: null },
          },
        }),
      ]);

    const countByStatus = new Map(
      statusGroups.map((row) => [row.status, row._count._all]),
    );

    return {
      availableCount: countByStatus.get("AVAILABLE") ?? 0,
      assignedCount: countByStatus.get("ASSIGNED") ?? 0,
      inRepairCount: countByStatus.get("IN_REPAIR") ?? 0,
      warrantyWithin90Count,
      overdueLoanCount,
    };
  },
);
