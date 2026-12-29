import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { MAINTENANCE_KIND_LABELS, nextDueAfterVisit, type MaintenanceKind } from "@/src/modules/assets/lib/maintenance";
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

export async function recordVisit(actor: MaintenanceActor, assetId: string, input: VisitInput): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const asset = await assetOf(tx, actor, assetId);
    if (!asset) return { ok: false, message: "We couldn't find this asset. It may have been deleted — refresh the page." };
    const schedule = input.scheduleId ? await tx.assetMaintenanceSchedule.findFirst({ where: { id: input.scheduleId, assetId: asset.id } }) : null;
    if (input.scheduleId && !schedule) return { ok: false, message: "That schedule is not on this asset." };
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
    let moved = "";
    if (schedule) {
      const next = nextDueAfterVisit(iso(schedule.nextDueOn), input.performedOn, schedule.everyMonths);
      await tx.assetMaintenanceSchedule.update({ where: { id: schedule.id }, data: { nextDueOn: day(next) } });
      moved = ` ${schedule.title} is next due ${next}.`;
    }
    await audit(tx, actor, "ASSET_MAINTENANCE_RECORDED", visit.id, `Recorded ${MAINTENANCE_KIND_LABELS[input.kind].toLowerCase()} "${input.title}" on ${asset.assetNumber}.`, { assetId: asset.id, performedOn: input.performedOn, cost: input.cost, scheduleId: schedule?.id ?? null });
    return { ok: true, message: `Recorded on ${asset.assetNumber}.${moved}` };
  });
}

export async function editVisit(actor: MaintenanceActor, visitId: string, input: Omit<VisitInput, "scheduleId">): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const visit = await tx.assetMaintenance.findFirst({ where: { id: visitId, organizationId: actor.organizationId } });
    if (!visit) return { ok: false, message: "We couldn't find this record. It may have been deleted — refresh the page." };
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

export type ScheduleInput = { title: string; everyMonths: number; nextDueOn: string; isActive?: boolean };

export async function addSchedule(actor: MaintenanceActor, assetId: string, input: ScheduleInput): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const asset = await assetOf(tx, actor, assetId);
    if (!asset) return { ok: false, message: "We couldn't find this asset. It may have been deleted — refresh the page." };
    const made = await tx.assetMaintenanceSchedule.create({
      data: { organizationId: actor.organizationId, assetId: asset.id, title: input.title, everyMonths: input.everyMonths, nextDueOn: day(input.nextDueOn), createdByUserId: actor.userId },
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
      data: { title: input.title, everyMonths: input.everyMonths, nextDueOn: day(input.nextDueOn), isActive: input.isActive ?? found.isActive },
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
