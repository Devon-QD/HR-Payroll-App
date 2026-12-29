import "server-only";

import { prisma } from "@/lib/prisma";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { getLeavingManagers } from "@/src/modules/assets/data/get-leaving-managers";
import { getFillable } from "@/src/modules/assets/data/get-missing-details";
import { listMaintenanceDue } from "@/src/modules/assets/data/get-maintenance";
import { listRepairsOut } from "@/src/modules/assets/data/get-repairs";
import { repairDue } from "@/src/modules/assets/lib/repairs";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { WARRANTY_EXPIRING_SOON_DAYS } from "@/src/modules/assets/lib/asset-attention-rules";
import { warrantyFilterCutoff } from "@/src/modules/assets/lib/asset-enums";
import { getRegister } from "@/src/modules/inventory/data/get-inventory";
import type { Within } from "@/src/modules/inventory/lib/stock-registers";
import { STATUS_ORDER, type StockStatus } from "@/src/modules/inventory/lib/levels";
import { utcDay, type AttentionRow } from "@/src/modules/assets/lib/resource-overview";

/**
 * The Resources overview: a few figures from each engine and one list of
 * what needs someone. It reads what the asset register and the stock
 * register already work out, so the numbers always match those pages.
 */

const NEEDS_ORDER: readonly StockStatus[] = ["out", "critical", "reorder"];

export async function getAssetOverview(organizationId: string, access: AssetAccess) {
  const scope = access.where("view");
  const base = { organizationId, archivedAt: null, AND: [scope] };
  const now = new Date();
  const todayUtc = new Date(utcDay(now));
  const warrantyEnded = { ...base, warrantyEndsOn: { lt: todayUtc } };
  const [statusGroups, ended, ending, oldestEnded, overdueLoans, neverCounted, leaverCases] = await Promise.all([
    prisma.asset.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    prisma.asset.count({ where: warrantyEnded }),
    prisma.asset.count({ where: { ...base, warrantyEndsOn: { gte: todayUtc, lte: warrantyFilterCutoff(WARRANTY_EXPIRING_SOON_DAYS, now) } } }),
    prisma.asset.findFirst({ where: warrantyEnded, orderBy: { warrantyEndsOn: "asc" }, select: { warrantyEndsOn: true } }),
    prisma.asset.count({ where: { ...base, assignments: { some: { returnedAt: null, expectedReturnAt: { lt: todayUtc } } } } }),
    prisma.asset.count({ where: { ...base, verificationLines: { none: { observation: { not: "PENDING" }, observedAt: { not: null } } } } }),
    prisma.employeeOffboardingCase.findMany({
      where: { organizationId, status: { in: ["OPEN", "CLEARED"] } },
      select: { employeeId: true },
    }),
  ]);
  const today = todayIsoDate();
  const [due, out, fillable, unmanaged] = await Promise.all([
    listMaintenanceDue(organizationId, scope, today),
    listRepairsOut(organizationId, scope),
    access.can("edit") ? getFillable(access) : null,
    access.canEverywhere("manage_permissions") ? getLeavingManagers(access) : null,
  ]);
  const maintenance: AttentionRow[] = due.map((m) => ({
    key: `maintenance-${m.scheduleId}`,
    title: m.title,
    detail: `${m.assetNumber} · ${m.due.label}`,
    badge: "Maintenance",
    tone: m.due.state === "overdue" ? "warning" : "info",
    href: `/assets/${m.assetId}`,
  }));
  const repairs = out.map((r) => {
    const state = repairDue(r.dueBackOn, today);
    return {
      key: r.id,
      title: `${r.assetNumber} · ${r.fault}`,
      detail: [r.supplier ? `At ${r.supplier}` : null, `since ${formatDisplayDate(r.sentOn)}`, r.dueBackOn ? `due back ${formatDisplayDate(r.dueBackOn)}` : "no date given"].filter(Boolean).join(" · "),
      late: state?.state === "overdue",
      badge: state?.state === "overdue" ? state.label : null,
      href: `/assets/${r.assetId}`,
    };
  });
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
  return {
    figures: {
      total,
      assigned: count("ASSIGNED"),
      available: count("AVAILABLE"),
      inRepair: count("IN_REPAIR"),
      repairsLate: repairs.filter((r) => r.late).length,
      warrantyEnded: ended,
      warrantyEnding: ending,
      oldestWarrantyEnd: oldestEnded?.warrantyEndsOn?.toISOString().slice(0, 10) ?? null,
      overdueLoans,
      neverCounted,
      ...(unmanaged?.size ? { losingManagers: unmanaged.size } : {}),
      ...(fillable ? { missingDetails: fillable.rows.length } : {}),
      leaving: held.reduce((sum, h) => sum + (h.assignedEmployeeId ? h._count._all : 0), 0),
    },
    maintenance,
    repairs,
  };
}

export async function getStockOverview(organizationId: string, within: Within = null) {
  const { rows, counts } = await getRegister(organizationId, {}, within);
  const needing = rows
    // What is ordered already waits under On order instead.
    .filter((r) => NEEDS_ORDER.includes(r.stock) && !r.onTheWay)
    .sort((a, b) => STATUS_ORDER.indexOf(a.stock) - STATUS_ORDER.indexOf(b.stock) || a.name.localeCompare(b.name));
  return { figures: { items: counts.all, restock: counts.attention, out: counts.out, low: counts.low }, reorder: needing };
}
