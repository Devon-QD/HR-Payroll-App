import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { loadOdometers } from "@/src/modules/assets/services/odometers";
import { serviceDue } from "@/src/modules/assets/lib/odometer";
import { DUE_SOON_DAYS, type DueState, type MaintenanceKind } from "@/src/modules/assets/lib/maintenance";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const num = (v: { toString(): string } | null) => (v === null ? null : Number(v.toString()));

export type MaintenanceView = {
  schedules: { id: string; title: string; everyMonths: number; everyKm: number | null; nextDueKm: number | null; nextDueOn: string; isActive: boolean; due: DueState }[];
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
    km: number | null;
  }[];
  /** The latest odometer readings, newest first. */
  readings: { id: string; km: number; on: string }[];
  /** Null when the viewer may not see what assets cost. */
  total: number | null;
  currency: string;
};

/** One asset's maintenance (the caller has read the asset with scope). */
export async function getAssetMaintenance(organizationId: string, assetId: string, currency: string, today: string, showsCost = true): Promise<MaintenanceView> {
  const [schedules, visits, readings] = await Promise.all([
    prisma.assetMaintenanceSchedule.findMany({ where: { organizationId, assetId }, orderBy: [{ isActive: "desc" }, { nextDueOn: "asc" }] }),
    prisma.assetMaintenance.findMany({
      where: { organizationId, assetId },
      orderBy: [{ performedOn: "desc" }, { createdAt: "desc" }],
      take: 200,
      include: { supplier: { select: { name: true } }, schedule: { select: { title: true } }, reading: { select: { km: true } } },
    }),
    prisma.assetOdometerReading.findMany({ where: { organizationId, assetId }, orderBy: [{ readOn: "desc" }, { km: "desc" }], take: 6, select: { id: true, km: true, readOn: true } }),
  ]);
  const userIds = [...new Set(visits.map((v) => v.recordedByUserId).filter((x): x is string => Boolean(x)))];
  const users = new Map((await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } })).map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
  return {
    schedules: schedules.map((s) => ({ id: s.id, title: s.title, everyMonths: s.everyMonths, everyKm: s.everyKm, nextDueKm: s.nextDueKm, nextDueOn: iso(s.nextDueOn), isActive: s.isActive, due: serviceDue(iso(s.nextDueOn), today, s.nextDueKm, readings[0]?.km ?? null) })),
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
      km: v.reading?.km ?? null,
    })),
    readings: readings.map((r) => ({ id: r.id, km: r.km, on: iso(r.readOn) })),
    total: showsCost ? Math.round(visits.reduce((n, v) => n + (num(v.cost) ?? 0), 0) * 100) / 100 : null,
    currency,
  };
}

export type DueMaintenance = { scheduleId: string; assetId: string; assetNumber: string; title: string; nextDueOn: string; due: DueState };

/** Active schedules overdue or due soon, by date or by distance, on assets the viewer may see. */
export async function listMaintenanceDue(organizationId: string, scope: Prisma.AssetWhereInput, today: string): Promise<DueMaintenance[]> {
  const until = new Date(`${today}T00:00:00.000Z`);
  until.setUTCDate(until.getUTCDate() + DUE_SOON_DAYS);
  const rows = await prisma.assetMaintenanceSchedule.findMany({
    where: { organizationId, isActive: true, OR: [{ nextDueOn: { lte: until } }, { nextDueKm: { not: null } }], asset: { AND: [{ archivedAt: null, status: { notIn: ["RETIRED", "LOST", "STOLEN"] } }, scope] } },
    orderBy: { nextDueOn: "asc" },
    take: 500,
    select: { id: true, title: true, nextDueOn: true, nextDueKm: true, asset: { select: { id: true, assetNumber: true } } },
  });
  const km = await loadOdometers(rows.filter((r) => r.nextDueKm !== null).map((r) => r.asset.id));
  return rows
    .map((r) => ({ scheduleId: r.id, assetId: r.asset.id, assetNumber: r.asset.assetNumber, title: r.title, nextDueOn: iso(r.nextDueOn), due: serviceDue(iso(r.nextDueOn), today, r.nextDueKm, km.get(r.asset.id)?.km ?? null) }))
    .filter((r) => r.due.state !== "later")
    .slice(0, 100);
}
