import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ConcurrentChangeError, isUniqueConstraintError } from "@/src/lib/db-concurrency";
import { lockAssetCustody } from "@/src/modules/assets/lib/asset-custody";
import { REPAIR_RESULT_LABELS, statusAfterRepair, type RepairResult } from "@/src/modules/assets/lib/repairs";
import type { MaintenanceActor, MaintenanceResult } from "@/src/modules/assets/services/maintenance";
import { supplierIdFor } from "@/src/modules/inventory/services/supplier-link";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const GONE = "We couldn't find this asset. It may have been deleted. Refresh the page.";
const ENDED = ["RETIRED", "LOST", "STOLEN"];

/** Said wherever something would hand out, or take back as ready, what a repairer still has. */
export const OUT_FOR_REPAIR = "This asset is out for repair. Record it back from repair first.";

const select = { id: true, assetNumber: true, status: true, condition: true, assignedEmployeeId: true, locationId: true, currencyCode: true } as const;

export function openRepair(tx: Prisma.TransactionClient, assetId: string) {
  return tx.assetRepair.findFirst({ where: { assetId, backOn: null } });
}

async function audit(tx: Prisma.TransactionClient, actor: MaintenanceActor, action: string, assetId: string, description: string, values: Prisma.InputJsonValue) {
  await tx.auditEvent.create({ data: { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "assets", action, entityType: "Asset", entityId: assetId, description, newValues: values, ...(actor.audit ?? {}) } });
}

/** Turns a lost race into words; anything else is a real fault. */
async function settle(work: () => Promise<MaintenanceResult>): Promise<MaintenanceResult> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ConcurrentChangeError) return { ok: false, message: error.message };
    if (isUniqueConstraintError(error)) return { ok: false, message: "It is already out for repair. Refresh the page." };
    throw error;
  }
}

export type SendInput = { fault: string; supplierName: string | null; reference: string | null; sentOn: string; dueBackOn: string | null };

/** Out for repair. Whoever has it keeps it in their name. The caller has checked scope. */
export async function sendForRepair(actor: MaintenanceActor, assetId: string, input: SendInput): Promise<MaintenanceResult> {
  return settle(() =>
    prisma.$transaction(async (tx) => {
      const asset = await tx.asset.findFirst({ where: { id: assetId, organizationId: actor.organizationId, archivedAt: null }, select });
      if (!asset) return { ok: false, message: GONE };
      if (ENDED.includes(asset.status)) return { ok: false, message: "This asset is no longer used. Put it back in use first." };
      if (input.dueBackOn && input.dueBackOn < input.sentOn) return { ok: false, message: "It cannot be due back before it was sent." };
      await lockAssetCustody(tx, asset);
      if (await openRepair(tx, asset.id)) return { ok: false, message: "It is already out for repair." };
      const supplierId = await supplierIdFor(tx, actor.organizationId, input.supplierName);
      const made = await tx.assetRepair.create({
        data: { organizationId: actor.organizationId, assetId: asset.id, fault: input.fault, supplierId, reference: input.reference, sentOn: day(input.sentOn), dueBackOn: input.dueBackOn ? day(input.dueBackOn) : null, sentByUserId: actor.userId },
      });
      await tx.asset.update({ where: { id: asset.id }, data: { status: "IN_REPAIR" } });
      await audit(tx, actor, "ASSET_SENT_FOR_REPAIR", asset.id, `Sent ${asset.assetNumber} for repair${input.supplierName ? ` to ${input.supplierName}` : ""}: ${input.fault}.`, { repairId: made.id, sentOn: input.sentOn, dueBackOn: input.dueBackOn, previousStatus: asset.status });
      return { ok: true, message: `${asset.assetNumber} is out for repair${input.supplierName ? ` with ${input.supplierName}` : ""}.` };
    }),
  );
}

export type ChangeInput = Omit<SendInput, "sentOn">;

/** A new date from the repairer, or a detail to put right, while it is away. */
export async function changeRepair(actor: MaintenanceActor, assetId: string, input: ChangeInput): Promise<MaintenanceResult> {
  return prisma.$transaction(async (tx) => {
    const repair = await tx.assetRepair.findFirst({ where: { assetId, organizationId: actor.organizationId, backOn: null }, include: { asset: { select: { assetNumber: true } } } });
    if (!repair) return { ok: false, message: "It is no longer out for repair. Refresh the page." };
    if (input.dueBackOn && input.dueBackOn < iso(repair.sentOn)) return { ok: false, message: "It cannot be due back before it was sent." };
    const supplierId = await supplierIdFor(tx, actor.organizationId, input.supplierName);
    await tx.assetRepair.update({ where: { id: repair.id }, data: { fault: input.fault, supplierId, reference: input.reference, dueBackOn: input.dueBackOn ? day(input.dueBackOn) : null } });
    await audit(tx, actor, "ASSET_REPAIR_UPDATED", assetId, `Updated the repair of ${repair.asset.assetNumber}.`, { repairId: repair.id, dueBackOn: input.dueBackOn });
    return { ok: true, message: "Saved." };
  });
}

export type BackInput = { result: RepairResult; backOn: string; done: string | null; cost: number | null; condition: string | null };

/**
 * Back from repair: the work and its cost go on the maintenance record, and
 * the asset is with whoever has it, or on the shelf. Also ends In repair on an
 * asset nobody recorded as sent (marked by a damage report or a count).
 */
export async function backFromRepair(actor: MaintenanceActor, assetId: string, input: BackInput): Promise<MaintenanceResult> {
  return settle(() =>
    prisma.$transaction(async (tx) => {
      const asset = await tx.asset.findFirst({ where: { id: assetId, organizationId: actor.organizationId, archivedAt: null }, select });
      if (!asset) return { ok: false, message: GONE };
      if (asset.status !== "IN_REPAIR") return { ok: false, message: "It is no longer in repair. Refresh the page." };
      await lockAssetCustody(tx, asset);
      const repair = await openRepair(tx, asset.id);
      if (repair && input.backOn < iso(repair.sentOn)) return { ok: false, message: "It cannot be back before it was sent." };
      const held = (await tx.assetAssignment.count({ where: { assetId: asset.id, returnedAt: null } })) > 0;
      const status = statusAfterRepair(held, input.result);
      const fixed = input.result === "FIXED";
      const visit = await tx.assetMaintenance.create({
        data: {
          organizationId: actor.organizationId,
          assetId: asset.id,
          kind: "REPAIR",
          title: `${fixed ? "" : "Not fixed: "}${input.done ?? repair?.fault ?? "Repair"}`.slice(0, 160),
          performedOn: day(input.backOn),
          cost: input.cost,
          currencyCode: asset.currencyCode,
          supplierId: repair?.supplierId ?? null,
          reference: repair?.reference ?? null,
          notes: repair && input.done ? `Fault: ${repair.fault}` : null,
          recordedByUserId: actor.userId,
        },
      });
      // Before the status changes, so the database does not end it for us.
      if (repair) await tx.assetRepair.update({ where: { id: repair.id }, data: { backOn: day(input.backOn), result: input.result, backByUserId: actor.userId, maintenanceId: visit.id } });
      await tx.asset.update({ where: { id: asset.id }, data: { status, ...(input.condition ? { condition: input.condition as typeof asset.condition } : {}) } });
      await audit(tx, actor, "ASSET_BACK_FROM_REPAIR", asset.id, `${asset.assetNumber} is back from repair: ${REPAIR_RESULT_LABELS[input.result].toLowerCase()}.`, { repairId: repair?.id ?? null, maintenanceId: visit.id, backOn: input.backOn, status });
      const next = held ? "It is with whoever has it." : fixed ? "It is ready to give out." : "It is waiting to be checked.";
      return { ok: true, message: `${asset.assetNumber} is back. ${next}` };
    }),
  );
}
