import { cache } from "react";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { employeeDisplayName } from "@/src/modules/assets/lib/employee-label";
import { WARRANTY_EXPIRING_SOON_DAYS } from "@/src/modules/assets/lib/asset-attention-rules";
import {
  ASSET_STATUSES,
  warrantyFilterCutoff,
  type AssetCategoryValue,
  type AssetStatusValue,
} from "@/src/modules/assets/lib/asset-enums";

/**
 * Distinct assets with an expired warranty, a warranty inside the 90-day
 * window, or an open loan past expectedReturnAt. One asset matching more
 * than one rule is counted once.
 */
export function assetAttentionRequiredWhere(
  now = new Date(),
): Prisma.AssetWhereInput {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const todayUtc = new Date(now);
  todayUtc.setUTCHours(0, 0, 0, 0);
  const warrantyCutoff = warrantyFilterCutoff(WARRANTY_EXPIRING_SOON_DAYS, today);

  return {
    OR: [
      {
        warrantyEndsOn: {
          not: null,
          lte: warrantyCutoff,
        },
      },
      {
        assignments: {
          some: {
            returnedAt: null,
            expectedReturnAt: { not: null, lt: todayUtc },
          },
        },
      },
    ],
  };
}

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
 * `register` narrows the counts to one register.
 */
export const getAssetAttentionMetrics = cache(
  async function getAssetAttentionMetrics(
    register: Prisma.AssetWhereInput | null = null,
  ): Promise<AssetAttentionMetrics> {
    const organizationId = await getSessionOrganizationId();
    if (!organizationId) {
      return EMPTY_METRICS;
    }

    // Viewer's asset scope, wrapped in AND so it never collides with the
    // OR keys of the attention / warranty filters spread in below.
    const scope = await assetWhereFor("view");
    const base = {
      organizationId,
      archivedAt: null,
      AND: register ? [scope, register] : [scope],
    } satisfies Prisma.AssetWhereInput;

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
            asset: base,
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

export type AssetRecentAssignment = {
  id: string;
  assetId: string;
  assetNumber: string;
  /** ISO timestamp from AssetAssignment.assignedAt. */
  assignedAt: string;
  /** Employee or office on the assignment. Null when neither was stored. */
  custodian: string | null;
};

export type AssetRegisterSummary = {
  /** Every register status, including zeros. Archived assets excluded. */
  statusCounts: Record<AssetStatusValue, number>;
  /** Sum of statusCounts. Archived assets excluded. */
  totalCount: number;
  /**
   * Distinct assets in the attention window (expired warranty, warranty
   * within 90 days, or overdue loan). Matches `/assets?attention=required`.
   */
  attentionRequiredCount: number;
  /** Categories that actually have assets. Empty categories are omitted. */
  categoryCounts: Array<{ category: AssetCategoryValue; count: number }>;
  /** warrantyEndsOn before today. Matches `/assets?warranty=expired`. */
  warrantyExpiredCount: number;
  /** Newest assignment rows. Empty when the org has none. */
  recentAssignments: AssetRecentAssignment[];
};

function zeroStatusCounts(): Record<AssetStatusValue, number> {
  return {
    AVAILABLE: 0,
    ASSIGNED: 0,
    IN_REPAIR: 0,
    AWAITING_CHECK: 0,
    RETIRED: 0,
    LOST: 0,
    STOLEN: 0,
  };
}

const EMPTY_SUMMARY: AssetRegisterSummary = {
  statusCounts: zeroStatusCounts(),
  totalCount: 0,
  attentionRequiredCount: 0,
  categoryCounts: [],
  warrantyExpiredCount: 0,
  recentAssignments: [],
};

/**
 * Real status and category totals for the register summary.
 * Separate from attention metrics so the home dashboard query stays unchanged.
 */
export const getAssetRegisterSummary = cache(
  async function getAssetRegisterSummary(
    register: Prisma.AssetWhereInput | null = null,
  ): Promise<AssetRegisterSummary> {
    const organizationId = await getSessionOrganizationId();
    if (!organizationId) {
      return EMPTY_SUMMARY;
    }

    // Viewer's asset scope, wrapped in AND so it never collides with the
    // OR keys of the attention / warranty filters spread in below.
    const scope = await assetWhereFor("view");
    const base = {
      organizationId,
      archivedAt: null,
      AND: register ? [scope, register] : [scope],
    } satisfies Prisma.AssetWhereInput;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [
      statusGroups,
      categoryGroups,
      warrantyExpiredCount,
      attentionRequiredCount,
      recentRows,
    ] = await Promise.all([
        prisma.asset.groupBy({
          by: ["status"],
          where: base,
          _count: { _all: true },
        }),
        prisma.asset.groupBy({
          by: ["category"],
          where: base,
          _count: { _all: true },
        }),
        prisma.asset.count({
          where: {
            ...base,
            warrantyEndsOn: {
              not: null,
              lt: today,
            },
          },
        }),
        prisma.asset.count({
          where: {
            ...base,
            ...assetAttentionRequiredWhere(),
          },
        }),
        prisma.assetAssignment.findMany({
          where: {
            organizationId,
            asset: base,
          },
          orderBy: [{ assignedAt: "desc" }, { createdAt: "desc" }],
          take: 5,
          select: {
            id: true,
            assignedAt: true,
            employee: {
              select: {
                employeeNumber: true,
                firstName: true,
                lastName: true,
                preferredName: true,
              },
            },
            location: { select: { name: true } },
            asset: { select: { id: true, assetNumber: true } },
          },
        }),
      ]);

    const statusCounts = zeroStatusCounts();
    for (const row of statusGroups) {
      const status = row.status;
      if ((ASSET_STATUSES as readonly string[]).includes(status)) {
        statusCounts[status as AssetStatusValue] = row._count._all;
      }
    }

    const categoryCounts = categoryGroups
      .filter((row) => row._count._all > 0)
      .map((row) => ({
        category: row.category,
        count: row._count._all,
      }))
      .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

    const recentAssignments = recentRows.map((row) => {
      const custodian = row.employee
        ? `${employeeDisplayName(row.employee)} (#${row.employee.employeeNumber})`
        : row.location?.name ?? null;
      return {
        id: row.id,
        assetId: row.asset.id,
        assetNumber: row.asset.assetNumber,
        assignedAt: row.assignedAt.toISOString(),
        custodian,
      };
    });

    const totalCount = (Object.values(statusCounts) as number[]).reduce(
      (sum, count) => sum + count,
      0,
    );

    return {
      statusCounts,
      totalCount,
      attentionRequiredCount,
      categoryCounts,
      warrantyExpiredCount,
      recentAssignments,
    };
  },
);
