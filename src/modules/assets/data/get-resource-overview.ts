import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { listMaintenanceDue } from "@/src/modules/assets/data/get-maintenance";
import { todayIsoDate } from "@/src/lib/today";
import { assetAttentionRequiredWhere } from "@/src/modules/assets/data/get-asset-attention-metrics";
import { assetDisplayName } from "@/src/modules/assets/lib/employee-assigned-asset";
import { getRegister } from "@/src/modules/inventory/data/get-inventory";
import { quantityLabel, STATUS_ORDER, type StockStatus } from "@/src/modules/inventory/lib/levels";
import { assetAttentionReason, utcDay, type AttentionRow, type AttentionTone } from "@/src/modules/assets/lib/resource-overview";

export { mergeAttention, type AttentionRow } from "@/src/modules/assets/lib/resource-overview";

/**
 * The Resources overview: a few figures from each engine and one list of
 * what needs someone. It reads what the asset register and the stock
 * register already work out, so the numbers always match those pages.
 */

const TAKE = 6;

const STOCK_TONE: Partial<Record<StockStatus, AttentionTone>> = { out: "danger", critical: "danger", reorder: "warning" };

export async function getAssetOverview(organizationId: string, access: AssetAccess) {
  const scope = access.where("view");
  const base = { organizationId, archivedAt: null, AND: [scope] };
  const now = new Date();
  const todayUtc = new Date(utcDay(now));
  const [statusGroups, attentionCount, attentionAssets, leaverCases] = await Promise.all([
    prisma.asset.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    prisma.asset.count({ where: { ...base, ...assetAttentionRequiredWhere(now) } }),
    prisma.asset.findMany({
      where: { ...base, ...assetAttentionRequiredWhere(now) },
      orderBy: [{ warrantyEndsOn: "asc" }, { assetNumber: "asc" }],
      take: TAKE,
      select: {
        id: true,
        assetNumber: true,
        manufacturer: true,
        modelName: true,
        warrantyEndsOn: true,
        assignments: {
          where: { returnedAt: null, expectedReturnAt: { not: null, lt: todayUtc } },
          select: { expectedReturnAt: true },
          take: 1,
        },
      },
    }),
    prisma.employeeOffboardingCase.findMany({
      where: { organizationId, status: { in: ["OPEN", "CLEARED"] } },
      select: { employeeId: true, employee: { select: { firstName: true, lastName: true, preferredName: true } } },
    }),
  ]);
  const due = await listMaintenanceDue(organizationId, scope, todayIsoDate());
  const maintenance: AttentionRow[] = due.map((m) => ({
    key: `maintenance-${m.scheduleId}`,
    kind: "maintenance",
    title: m.title,
    detail: `${m.assetNumber} · ${m.due.label}`,
    badge: "Maintenance",
    tone: m.due.state === "overdue" ? "warning" : "info",
    href: `/assets/${m.assetId}`,
  }));
  const count = (status: string) => statusGroups.find((g) => g.status === status)?._count._all ?? 0;
  const total = statusGroups.reduce((sum, g) => sum + g._count._all, 0);

  // Leavers still holding equipment: consumables are never "held", so only assets count.
  const leaverIds = [...new Set(leaverCases.map((c) => c.employeeId))];
  const held = leaverIds.length
    ? await prisma.asset.groupBy({
        by: ["assignedEmployeeId"],
        where: { ...base, assignedEmployeeId: { in: leaverIds } },
        _count: { _all: true },
      })
    : [];
  const leavers = held
    .filter((h) => h.assignedEmployeeId && h._count._all > 0)
    .map((h) => {
      const person = leaverCases.find((c) => c.employeeId === h.assignedEmployeeId)!.employee;
      const name = `${person.preferredName?.trim() || person.firstName} ${person.lastName}`.trim();
      const n = h._count._all;
      return {
        key: `leaver-${h.assignedEmployeeId}`,
        kind: "leaver" as const,
        title: `${name} is leaving`,
        detail: `${n} asset${n === 1 ? "" : "s"} to return`,
        badge: "Pending return",
        tone: "info" as const,
        href: `/people/employees/${h.assignedEmployeeId}/assets`,
      };
    });

  const assets: AttentionRow[] = attentionAssets.map((a) => {
    const reason = assetAttentionReason({ warrantyEndsOn: a.warrantyEndsOn, overdueSince: a.assignments[0]?.expectedReturnAt ?? null }, now);
    return {
      key: `asset-${a.id}`,
      kind: "asset",
      title: assetDisplayName(a),
      detail: `${a.assetNumber} · ${reason.detail}`,
      badge: reason.badge,
      tone: reason.tone,
      href: `/assets/${a.id}`,
    };
  });

  return {
    figures: {
      total,
      assigned: count("ASSIGNED"),
      available: count("AVAILABLE"),
      inRepair: count("IN_REPAIR"),
      attention: attentionCount,
      leaving: held.reduce((sum, h) => sum + (h.assignedEmployeeId ? h._count._all : 0), 0),
      maintenanceDue: due.length,
      maintenanceOverdue: due.filter((m) => m.due.state === "overdue").length,
    },
    assets,
    leavers,
    maintenance,
  };
}

export async function getStockOverview(organizationId: string) {
  const { rows, counts } = await getRegister(organizationId);
  const needing = rows
    .filter((r) => STOCK_TONE[r.stock])
    .sort((a, b) => STATUS_ORDER.indexOf(a.stock) - STATUS_ORDER.indexOf(b.stock) || a.name.localeCompare(b.name));
  const list: AttentionRow[] = needing.slice(0, TAKE).map((r) => ({
    key: `stock-${r.id}`,
    kind: "stock",
    title: r.name,
    detail:
      r.stock === "out"
        ? "None available"
        : `${quantityLabel(r.available, r.unit)} left${r.levels?.reorderAt != null ? ` · reorder at ${r.levels.reorderAt}` : ""}`,
    badge: r.stock === "out" ? "Out of stock" : r.stock === "critical" ? "Critical" : "Low stock",
    tone: STOCK_TONE[r.stock]!,
    href: `/assets/inventory?item=${r.id}`,
  }));
  return { figures: { items: counts.all, restock: counts.attention, out: counts.out, low: counts.low }, list };
}
