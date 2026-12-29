import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { addMonths, MAINTENANCE_KIND_LABELS, nextDueAfterVisit, type MaintenanceKind } from "@/src/modules/assets/lib/maintenance";
import { kmText, readingProblem } from "@/src/modules/assets/lib/odometer";
import { formatDisplayDate } from "@/src/lib/format";
import { supplierIdFor } from "@/src/modules/inventory/services/supplier-link";

export type MaintenanceActor = { organizationId: string; userId: string; audit?: { ipAddress?: string | null; userAgent?: string | null } };
export type MaintenanceResult = { ok: true; message: string } | { ok: false; message: string };

export type VisitInput = {
  kind: MaintenanceKind;
  title: string;
  performedOn: string;
  /** Undefined: this person may not see cost, so what is recorded stays. */
  cost?: number | null;
  supplierName: string | null;
  reference: string | null;
  notes: string | null;
  scheduleId: string | null;
  /** What the odometer read, for a vehicle. */
  km?: number | null;
  /** When the next one is due, after this distance or time: sets the vehicle's service. */
  next?: { everyKm: number; everyMonths: number };
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

async function audit(tx: Prisma.TransactionClient, actor: MaintenanceActor, action: string, entityId: string, description: string, values?: Prisma.InputJsonValue) {
  await tx.auditEvent.create({
    data: { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "assets", action, entityType: "AssetMaintenance", entityId, description, newValues: values, ...(actor.audit ?? {}) },
  });
}

/** The asset in this organisation (the caller has checked scope). */
async function assetOf(tx: Prisma.TransactionClient, actor: MaintenanceActor, assetId: string) {
  return tx.asset.findFirst({ where: { id: assetId, organizationId: actor.organizationId }, select: { id: true, assetNumber: true, currencyCode: true } });
}

/** The asset's readings, held still until this is saved. */
async function readingsOf(tx: Prisma.TransactionClient, assetId: string, except?: string) {
  await tx.$queryRaw`SELECT "id" FROM "assets"."assets" WHERE "id" = ${assetId} FOR UPDATE`;
  const rows = await tx.assetOdometerReading.findMany({ where: { assetId, ...(except ? { id: { not: except } } : {}) }, select: { id: true, km: true, readOn: true } });
  return rows.map((row) => ({ id: row.id, km: row.km, on: iso(row.readOn) }));
}

/** The schedule this service belongs to: the one by distance, or one already called Service. */
async function serviceSchedule(tx: Prisma.TransactionClient, assetId: string) {
  const rows = await tx.assetMaintenanceSchedule.findMany({ where: { assetId, isActive: true }, orderBy: { createdAt: "asc" } });
  return rows.find((row) => row.everyKm !== null) ?? rows.find((row) => row.title.trim().toLowerCase() === "service") ?? null;
}

export async function recordVisit(actor: MaintenanceActor, assetId: string, input: VisitInput): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const asset = await assetOf(tx, actor, assetId);
    if (!asset) return { ok: false, message: "We couldn't find this asset. It may have been deleted — refresh the page." };
    let schedule = input.scheduleId ? await tx.assetMaintenanceSchedule.findFirst({ where: { id: input.scheduleId, assetId: asset.id } }) : input.next ? await serviceSchedule(tx, assetId) : null;
    if (input.scheduleId && !schedule) return { ok: false, message: "That schedule is not on this asset." };
    const km = input.km ?? null;
    if (km === null && (input.next || schedule?.everyKm)) return { ok: false, message: "Enter what the odometer reads: this service is also due by distance." };
    if (km !== null) {
      const problem = readingProblem(km, input.performedOn, await readingsOf(tx, asset.id));
      if (problem) return { ok: false, message: problem };
    }
    // One written up late does not move the schedule back.
    const late = schedule ? (await tx.assetMaintenance.count({ where: { scheduleId: schedule.id, performedOn: { gt: day(input.performedOn) } } })) > 0 : false;
    if (input.next && km !== null) {
      const set = { everyKm: input.next.everyKm, everyMonths: input.next.everyMonths, nextDueKm: km + input.next.everyKm, nextDueOn: day(addMonths(input.performedOn, input.next.everyMonths)) };
      if (!schedule) schedule = await tx.assetMaintenanceSchedule.create({ data: { organizationId: actor.organizationId, assetId: asset.id, title: "Service", createdByUserId: actor.userId, ...set } });
      else if (!late) schedule = await tx.assetMaintenanceSchedule.update({ where: { id: schedule.id }, data: set });
    }
    const supplierId = await supplierIdFor(tx, actor.organizationId, input.supplierName);
    const visit = await tx.assetMaintenance.create({
      data: {
        organizationId: actor.organizationId,
        assetId: asset.id,
        kind: input.kind,
        title: input.title,
        performedOn: day(input.performedOn),
        cost: input.cost,
        currencyCode: asset.currencyCode,
        supplierId,
        reference: input.reference,
        notes: input.notes,
        scheduleId: schedule?.id ?? null,
        recordedByUserId: actor.userId,
      },
    });
    if (km !== null) await tx.assetOdometerReading.create({ data: { organizationId: actor.organizationId, assetId: asset.id, km, readOn: day(input.performedOn), maintenanceId: visit.id, recordedByUserId: actor.userId } });
    let moved = "";
    if (schedule) {
      if (!input.next) {
        const nextDueKm = schedule.everyKm !== null && km !== null && !late ? km + schedule.everyKm : schedule.nextDueKm;
        schedule = await tx.assetMaintenanceSchedule.update({ where: { id: schedule.id }, data: { nextDueOn: day(nextDueAfterVisit(iso(schedule.nextDueOn), input.performedOn, schedule.everyMonths)), nextDueKm } });
      }
      const on = formatDisplayDate(iso(schedule.nextDueOn));
      moved = ` ${schedule.title} is next due ${schedule.nextDueKm !== null ? `at ${kmText(schedule.nextDueKm)} or on ${on}` : on}.`;
    }
    await audit(tx, actor, "ASSET_MAINTENANCE_RECORDED", visit.id, `Recorded ${MAINTENANCE_KIND_LABELS[input.kind].toLowerCase()} "${input.title}" on ${asset.assetNumber}.`, { assetId: asset.id, performedOn: input.performedOn, cost: input.cost, scheduleId: schedule?.id ?? null, km });
    return { ok: true, message: `Recorded on ${asset.assetNumber}.${moved}` };
  });
}

export async function editVisit(actor: MaintenanceActor, visitId: string, input: Omit<VisitInput, "scheduleId">): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const visit = await tx.assetMaintenance.findFirst({ where: { id: visitId, organizationId: actor.organizationId } });
    if (!visit) return { ok: false, message: "We couldn't find this record. It may have been deleted — refresh the page." };
    const reading = await tx.assetOdometerReading.findUnique({ where: { maintenanceId: visit.id } });
    if (reading && iso(reading.readOn) !== input.performedOn) {
      const problem = readingProblem(reading.km, input.performedOn, await readingsOf(tx, visit.assetId, reading.id));
      if (problem) return { ok: false, message: problem };
      await tx.assetOdometerReading.update({ where: { id: reading.id }, data: { readOn: day(input.performedOn) } });
    }
    const supplierId = await supplierIdFor(tx, actor.organizationId, input.supplierName);
    await tx.assetMaintenance.update({
      where: { id: visit.id },
      data: { kind: input.kind, title: input.title, performedOn: day(input.performedOn), cost: input.cost, supplierId, reference: input.reference, notes: input.notes },
    });
    await audit(tx, actor, "ASSET_MAINTENANCE_UPDATED", visit.id, `Updated maintenance "${input.title}".`, { performedOn: input.performedOn, cost: input.cost });
    return { ok: true, message: "Saved." };
  });
}

/** Deleting a visit leaves its schedule's due date as it is (it can be edited). */
export async function deleteVisit(actor: MaintenanceActor, visitId: string): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const visit = await tx.assetMaintenance.findFirst({ where: { id: visitId, organizationId: actor.organizationId } });
    if (!visit) return { ok: false, message: "We couldn't find this record. It may have been deleted — refresh the page." };
    await tx.assetMaintenance.delete({ where: { id: visit.id } });
    await audit(tx, actor, "ASSET_MAINTENANCE_DELETED", visit.id, `Deleted maintenance "${visit.title}" (${iso(visit.performedOn)}).`, { assetId: visit.assetId, cost: visit.cost === null ? null : visit.cost.toString() });
    return { ok: true, message: `Deleted "${visit.title}".` };
  });
}

/** What the odometer reads on a day. */
export async function recordReading(actor: MaintenanceActor, assetId: string, km: number, on: string): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const asset = await assetOf(tx, actor, assetId);
    if (!asset) return { ok: false, message: "We couldn't find this asset. It may have been deleted — refresh the page." };
    const problem = readingProblem(km, on, await readingsOf(tx, asset.id));
    if (problem) return { ok: false, message: problem };
    const made = await tx.assetOdometerReading.create({ data: { organizationId: actor.organizationId, assetId: asset.id, km, readOn: day(on), recordedByUserId: actor.userId } });
    await audit(tx, actor, "ASSET_ODOMETER_RECORDED", made.id, `Odometer of ${asset.assetNumber}: ${kmText(km)}.`, { assetId: asset.id, km, readOn: on });
    return { ok: true, message: `${asset.assetNumber} is at ${kmText(km)}.` };
  });
}

/** Put a mistyped reading right. A service that was set from it moves with it. */
export async function correctReading(actor: MaintenanceActor, readingId: string, km: number): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const found = await tx.assetOdometerReading.findFirst({ where: { id: readingId, organizationId: actor.organizationId }, include: { maintenance: { select: { schedule: true } } } });
    if (!found) return { ok: false, message: "We couldn't find this reading. Refresh the page." };
    const problem = readingProblem(km, iso(found.readOn), await readingsOf(tx, found.assetId, found.id));
    if (problem) return { ok: false, message: problem };
    await tx.assetOdometerReading.update({ where: { id: found.id }, data: { km } });
    const schedule = found.maintenance?.schedule;
    if (schedule?.everyKm && schedule.nextDueKm === found.km + schedule.everyKm) await tx.assetMaintenanceSchedule.update({ where: { id: schedule.id }, data: { nextDueKm: km + schedule.everyKm } });
    await audit(tx, actor, "ASSET_ODOMETER_CORRECTED", found.id, `Corrected an odometer reading from ${kmText(found.km)} to ${kmText(km)}.`, { assetId: found.assetId, from: found.km, to: km });
    return { ok: true, message: `Corrected to ${kmText(km)}.` };
  });
}

export type ScheduleInput = { title: string; everyMonths: number; nextDueOn: string; isActive?: boolean; /** Also by distance: both, or null for by date only. Undefined leaves it as it is. */ distance?: { everyKm: number; nextDueKm: number } | null };
const distanceOf = (input: ScheduleInput) => (input.distance === undefined ? {} : { everyKm: input.distance?.everyKm ?? null, nextDueKm: input.distance?.nextDueKm ?? null });

export async function addSchedule(actor: MaintenanceActor, assetId: string, input: ScheduleInput): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const asset = await assetOf(tx, actor, assetId);
    if (!asset) return { ok: false, message: "We couldn't find this asset. It may have been deleted — refresh the page." };
    const made = await tx.assetMaintenanceSchedule.create({
      data: { organizationId: actor.organizationId, assetId: asset.id, title: input.title, everyMonths: input.everyMonths, nextDueOn: day(input.nextDueOn), createdByUserId: actor.userId, ...distanceOf(input) },
    });
    await audit(tx, actor, "ASSET_MAINTENANCE_SCHEDULED", made.id, `Scheduled "${input.title}" on ${asset.assetNumber}, every ${input.everyMonths} months, next ${input.nextDueOn}.`, { assetId: asset.id, ...input });
    return { ok: true, message: `"${input.title}" is scheduled, next due ${input.nextDueOn}.` };
  });
}

export async function editSchedule(actor: MaintenanceActor, scheduleId: string, input: ScheduleInput): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const found = await tx.assetMaintenanceSchedule.findFirst({ where: { id: scheduleId, organizationId: actor.organizationId } });
    if (!found) return { ok: false, message: "We couldn't find this schedule. It may have been deleted — refresh the page." };
    await tx.assetMaintenanceSchedule.update({
      where: { id: found.id },
      data: { title: input.title, everyMonths: input.everyMonths, nextDueOn: day(input.nextDueOn), isActive: input.isActive ?? found.isActive, ...distanceOf(input) },
    });
    await audit(tx, actor, "ASSET_MAINTENANCE_SCHEDULE_UPDATED", found.id, `Updated schedule "${input.title}".`, { ...input });
    return { ok: true, message: "Saved." };
  });
}

/** Past visits stay; they just no longer point at the schedule. */
export async function deleteSchedule(actor: MaintenanceActor, scheduleId: string): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const found = await tx.assetMaintenanceSchedule.findFirst({ where: { id: scheduleId, organizationId: actor.organizationId } });
    if (!found) return { ok: false, message: "We couldn't find this schedule. It may have been deleted — refresh the page." };
    await tx.assetMaintenanceSchedule.delete({ where: { id: found.id } });
    await audit(tx, actor, "ASSET_MAINTENANCE_SCHEDULE_DELETED", found.id, `Deleted schedule "${found.title}".`, { assetId: found.assetId });
    return { ok: true, message: `Deleted "${found.title}". Past visits are kept.` };
  });
}
