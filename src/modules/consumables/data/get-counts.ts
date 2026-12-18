import "server-only";

import { prisma } from "@/lib/prisma";
import { userNames } from "@/src/lib/user-names";
import { didSteps } from "@/src/lib/who-did-what";
import { countDifference } from "@/src/modules/consumables/lib/count-rules";

export async function listCounts(organizationId: string) {
  const rows = await prisma.consumableCount.findMany({
    where: { organizationId },
    orderBy: { startedAt: "desc" },
    take: 100,
    select: {
      id: true,
      status: true,
      startedAt: true,
      startedByUserId: true,
      approvedAt: true,
      location: { select: { name: true } },
      lines: { select: { expected: true, counted: true } },
    },
  });
  const names = await userNames(rows.map((r) => r.startedByUserId));
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    storeName: r.location.name,
    startedAt: r.startedAt.toISOString(),
    startedBy: names.get(r.startedByUserId) ?? null,
    approvedAt: r.approvedAt?.toISOString() ?? null,
    lines: r.lines.length,
    counted: r.lines.filter((l) => l.counted !== null).length,
    differences: r.lines.filter((l) => countDifference(l.expected, l.counted) !== 0).length,
  }));
}

export async function getCount(organizationId: string, countId: string) {
  const count = await prisma.consumableCount.findFirst({
    where: { id: countId, organizationId },
    include: {
      location: { select: { id: true, name: true } },
      lines: {
        orderBy: [{ item: { category: { sortOrder: "asc" } } }, { item: { name: "asc" } }],
        include: {
          item: { select: { id: true, name: true, colour: true, unit: true, partNumber: true, category: { select: { name: true } }, levels: { where: { organizationId }, select: { locationId: true, shelf: true } } } },
        },
      },
    },
  });
  if (!count) return null;
  const names = await userNames([count.startedByUserId, count.submittedByUserId, count.approvedByUserId]);
  return {
    id: count.id,
    status: count.status,
    note: count.note,
    store: count.location,
    startedByUserId: count.startedByUserId,
    submittedByUserId: count.submittedByUserId,
    startedAt: count.startedAt.toISOString(),
    lines: count.lines.map((l) => ({
      id: l.id,
      itemId: l.item.id,
      name: l.item.name,
      colour: l.item.colour,
      unit: l.item.unit,
      partNumber: l.item.partNumber,
      category: l.item.category.name,
      shelf: l.item.levels.find((lv) => lv.locationId === count.locationId)?.shelf ?? null,
      expected: l.expected,
      counted: l.counted,
      reason: l.reason,
    })),
    steps: didSteps(names, [
      { action: "Started", userId: count.startedByUserId, at: count.startedAt },
      { action: "Counted and sent", userId: count.submittedByUserId, at: count.submittedAt },
      { action: "Approved", userId: count.approvedByUserId, at: count.approvedAt },
    ]),
  };
}

export type CountDetail = NonNullable<Awaited<ReturnType<typeof getCount>>>;
