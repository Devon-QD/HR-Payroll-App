import { prisma } from "@/lib/prisma";
import { type AssetCounts, periodKeyOf } from "@/src/modules/assets/lib/asset-trend";

/** Live register counts, as the Assets tiles count them. */
export async function countAssets(organizationId: string, now = new Date()): Promise<AssetCounts> {
  const todayUtc = new Date(now);
  todayUtc.setUTCHours(0, 0, 0, 0);
  const [groups, overdueLoans] = await Promise.all([
    prisma.asset.groupBy({ by: ["status"], where: { organizationId, archivedAt: null }, _count: { _all: true } }),
    prisma.assetAssignment.count({
      where: { organizationId, returnedAt: null, expectedReturnAt: { not: null, lt: todayUtc }, asset: { archivedAt: null } },
    }),
  ]);
  const count = (status: string) => groups.find((row) => row.status === status)?._count._all ?? 0;
  return {
    total: groups.reduce((sum, row) => sum + row._count._all, 0),
    assigned: count("ASSIGNED"),
    available: count("AVAILABLE"),
    inRepair: count("IN_REPAIR"),
    overdueLoans,
  };
}

/**
 * Scheduled job: the first run each month records each organisation's asset
 * counts once (the baseline for "since 1 Dec" on the tiles). Additive: one
 * new row per organisation and month, never updated.
 */
export async function takeMonthlyAssetSnapshots(now = new Date()): Promise<{ created: number }> {
  const periodKey = periodKeyOf(now);
  const organizations = await prisma.organization.findMany({ select: { id: true } });
  let created = 0;
  for (const { id } of organizations) {
    const existing = await prisma.assetCountSnapshot.findUnique({
      where: { organizationId_periodKey: { organizationId: id, periodKey } },
      select: { id: true },
    });
    if (existing) continue;
    const counts = await countAssets(id, now);
    const result = await prisma.assetCountSnapshot.createMany({
      data: [{ organizationId: id, periodKey, ...counts }],
      skipDuplicates: true,
    });
    created += result.count;
  }
  return { created };
}

/** This month's baseline (or null before the first snapshot). */
export async function getAssetMonthBaseline(organizationId: string, now = new Date()) {
  return prisma.assetCountSnapshot.findUnique({
    where: { organizationId_periodKey: { organizationId, periodKey: periodKeyOf(now) } },
  });
}
