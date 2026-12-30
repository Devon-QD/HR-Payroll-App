import "server-only";

import { prisma } from "@/lib/prisma";
import { isDriven, parseKm, serviceDue, USUAL_SERVICE } from "@/src/modules/assets/lib/odometer";
import type { DueState } from "@/src/modules/assets/lib/maintenance";
import { loadOdometers } from "@/src/modules/assets/services/odometers";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export type VehicleView = {
  km: number | null;
  on: string | null;
  /** What was typed when the record was made, until there is a reading. */
  start: number | null;
  /** The service set by distance, or the usual to begin with. */
  everyKm: number;
  everyMonths: number;
  next: (DueState & { on: string; km: number | null }) | null;
};

/** The odometer and next service of a vehicle; null for anything else. */
export async function getVehicle(asset: { id: string; categoryDefinitionId: string | null; attributes?: unknown }, today: string): Promise<VehicleView | null> {
  const [reading, schedules, driven] = await Promise.all([
    loadOdometers([asset.id]),
    prisma.assetMaintenanceSchedule.findMany({ where: { assetId: asset.id, isActive: true }, orderBy: { nextDueOn: "asc" } }),
    categoryIsDriven(asset.categoryDefinitionId),
  ]);
  const now = reading.get(asset.id) ?? null;
  const byKm = schedules.find((row) => row.everyKm !== null) ?? null;
  if (!driven && !now && !byKm) return null;
  const typed = asset.attributes && typeof asset.attributes === "object" ? (asset.attributes as Record<string, unknown>).odometer_km : null;
  return {
    km: now?.km ?? null,
    on: now?.on ?? null,
    start: now ? null : parseKm(typed),
    everyKm: byKm?.everyKm ?? USUAL_SERVICE.everyKm,
    everyMonths: byKm?.everyMonths ?? USUAL_SERVICE.everyMonths,
    next: byKm ? { ...serviceDue(iso(byKm.nextDueOn), today, byKm.nextDueKm, now?.km ?? null), on: iso(byKm.nextDueOn), km: byKm.nextDueKm } : null,
  };
}

/** Its category, or one above it, is for vehicles. */
async function categoryIsDriven(id: string | null): Promise<boolean> {
  const codes: string[] = [];
  const keys: string[] = [];
  for (let at = id, depth = 0; at && depth < 6; depth += 1) {
    const row: { code: string; parentId: string | null; fields: { key: string }[] } | null = await prisma.assetCategoryDefinition.findUnique({ where: { id: at }, select: { code: true, parentId: true, fields: { where: { isActive: true }, select: { key: true } } } });
    if (!row) break;
    codes.push(row.code);
    keys.push(...row.fields.map((field) => field.key));
    at = row.parentId;
  }
  return isDriven(codes, keys);
}

/** The soonest service of each asset, by date or distance (register pages). */
export async function loadNextServices(assetIds: readonly string[], today: string): Promise<Map<string, DueState & { on: string }>> {
  const schedules = await prisma.assetMaintenanceSchedule.findMany({ where: { assetId: { in: [...assetIds] }, isActive: true }, orderBy: { nextDueOn: "asc" }, select: { assetId: true, nextDueOn: true, nextDueKm: true } });
  const km = await loadOdometers(schedules.filter((row) => row.nextDueKm !== null).map((row) => row.assetId));
  const rank = { overdue: 0, soon: 1, later: 2 } as const;
  const next = new Map<string, DueState & { on: string }>();
  for (const row of schedules) {
    const due = { ...serviceDue(iso(row.nextDueOn), today, row.nextDueKm, km.get(row.assetId)?.km ?? null), on: iso(row.nextDueOn) };
    const found = next.get(row.assetId);
    if (!found || rank[due.state] < rank[found.state]) next.set(row.assetId, due);
  }
  return next;
}
