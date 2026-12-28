import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DUE_SOON_DAYS, dueState, type DueState, type MaintenanceKind } from "@/src/modules/assets/lib/maintenance";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const num = (v: { toString(): string } | null) => (v === null ? null : Number(v.toString()));

export type MaintenanceView = {
  schedules: { id: string; title: string; everyMonths: number; nextDueOn: string; isActive: boolean; due: DueState }[];
  visits: {
    id: string;
    kind: MaintenanceKind;
    title: string;
    performedOn: string;
    cost: number | null;
    supplierName: string | null;
    reference: string | null;
    notes: string | null;
    scheduleTitle: string | null;
    recordedBy: string | null;
  }[];
  /** Null when the viewer may not see what assets cost. */
  total: number | null;
  currency: string;
};

/** One asset's maintenance (the caller has read the asset with scope). */
export async function getAssetMaintenance(organizationId: string, assetId: string, currency: string, today: string, showsCost = true): Promise<MaintenanceView> {
  const [schedules, visits] = await Promise.all([
    prisma.assetMaintenanceSchedule.findMany({ where: { organizationId, assetId }, orderBy: [{ isActive: "desc" }, { nextDueOn: "asc" }] }),
    prisma.assetMaintenance.findMany({
      where: { organizationId, assetId },
      orderBy: [{ performedOn: "desc" }, { createdAt: "desc" }],
      take: 200,
      include: { supplier: { select: { name: true } }, schedule: { select: { title: true } } },
    }),
  ]);
  const userIds = [...new Set(visits.map((v) => v.recordedByUserId).filter((x): x is string => Boolean(x)))];
  const users = new Map((await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } })).map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
  return {
    schedules: schedules.map((s) => ({ id: s.id, title: s.title, everyMonths: s.everyMonths, nextDueOn: iso(s.nextDueOn), isActive: s.isActive, due: dueState(iso(s.nextDueOn), today) })),
    visits: visits.map((v) => ({
      id: v.id,
      kind: v.kind as MaintenanceKind,
      title: v.title,
      performedOn: iso(v.performedOn),
      cost: showsCost ? num(v.cost) : null,
      supplierName: v.supplier?.name ?? null,
      reference: v.reference,
      notes: v.notes,
      scheduleTitle: v.schedule?.title ?? null,
      recordedBy: v.recordedByUserId ? (users.get(v.recordedByUserId) ?? null) : null,
    })),
    total: showsCost ? Math.round(visits.reduce((n, v) => n + (num(v.cost) ?? 0), 0) * 100) / 100 : null,
    currency,
  };
}

export type DueMaintenance = { scheduleId: string; assetId: string; assetNumber: string; title: string; nextDueOn: string; due: DueState };

/** Active schedules overdue or due within DUE_SOON_DAYS, on assets the viewer may see. */
export async function listMaintenanceDue(organizationId: string, scope: Prisma.AssetWhereInput, today: string): Promise<DueMaintenance[]> {
  const until = new Date(`${today}T00:00:00.000Z`);
  until.setUTCDate(until.getUTCDate() + DUE_SOON_DAYS);
  const rows = await prisma.assetMaintenanceSchedule.findMany({
    where: { organizationId, isActive: true, nextDueOn: { lte: until }, asset: { AND: [{ archivedAt: null, status: { notIn: ["RETIRED", "LOST", "STOLEN"] } }, scope] } },
    orderBy: { nextDueOn: "asc" },
    take: 100,
    select: { id: true, title: true, nextDueOn: true, asset: { select: { id: true, assetNumber: true } } },
  });
  return rows.map((r) => ({ scheduleId: r.id, assetId: r.asset.id, assetNumber: r.asset.assetNumber, title: r.title, nextDueOn: iso(r.nextDueOn), due: dueState(iso(r.nextDueOn), today) }));
}
