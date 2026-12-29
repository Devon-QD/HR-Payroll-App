import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { toMilli } from "@/src/modules/inventory/lib/quantity";
import { averageCosts } from "@/src/modules/inventory/services/costing";
import { InventoryRefusal, postStockInTx } from "@/src/modules/inventory/services/stock-engine";

/**
 * Merge a duplicate item into the one to keep: its stock moves across in one
 * correction (ADJ) at the duplicate's average cost, its supplier links move
 * over, and the duplicate is archived with "merged into" so its history stays
 * readable. Nothing is deleted.
 */
export async function mergeItems(input: {
  organizationId: string;
  actorUserId: string;
  duplicateId: string;
  targetId: string;
  audit?: AuditRequestMetadata;
}): Promise<{ moved: number; movementId: string | null; movementNumber: string | null; targetName: string }> {
  const { organizationId, duplicateId, targetId } = input;
  if (duplicateId === targetId) throw new InventoryRefusal("Choose a different item to keep.");
  return prisma.$transaction(
    async (tx) => {
      // Lock both item rows in a fixed order so two merges can't cross.
      await tx.$queryRaw`SELECT "id" FROM "inventory"."items" WHERE "id" IN (${Prisma.join([duplicateId, targetId].sort())}) ORDER BY "id" FOR UPDATE`;
      const [dup, target] = await Promise.all(
        [duplicateId, targetId].map((id) =>
          tx.inventoryItem.findFirst({
            where: { id, organizationId },
            select: { id: true, name: true, sku: true, status: true, mergedIntoId: true, baseUnitId: true, tracksBatches: true, baseUnit: { select: { name: true } } },
          }),
        ),
      );
      if (!dup || !target) throw new InventoryRefusal("That item was not found. Reload the page.");
      if (dup.mergedIntoId) throw new InventoryRefusal(`${dup.name} was already merged into another item.`);
      if (target.mergedIntoId || target.status !== "ACTIVE") throw new InventoryRefusal(`${target.name} is archived. Choose an item in use to keep.`);
      if (dup.baseUnitId !== target.baseUnitId) {
        throw new InventoryRefusal(`${dup.name} is counted in ${dup.baseUnit.name.toLowerCase()} and ${target.name} in ${target.baseUnit.name.toLowerCase()}. Only items counted the same way can be merged.`);
      }

      const balances = await tx.inventoryBalance.findMany({ where: { itemId: dup.id }, select: { locationId: true, batchId: true, onHand: true, reserved: true } });
      if (balances.some((b) => Number(b.reserved) > 0)) throw new InventoryRefusal(`Some ${dup.name} is reserved for a request. Release or issue it first.`);
      if (balances.some((b) => b.batchId && Number(b.onHand) !== 0)) {
        throw new InventoryRefusal(`${dup.name} has stock in batches. Use it up or write it off first; batches can't be merged.`);
      }
      const openCount = await tx.inventoryStocktakeLine.findFirst({
        where: { itemId: { in: [dup.id, target.id] }, stocktake: { status: { in: ["COUNTING", "SUBMITTED"] } } },
        select: { stocktake: { select: { number: true } } },
      });
      if (openCount) throw new InventoryRefusal(`${openCount.stocktake.number} is counting these items. Finish or cancel it first.`);

      const stock = balances.filter((b) => !b.batchId && Number(b.onHand) > 0);
      let posted: { transactionId: string; number: string } | null = null;
      if (stock.length) {
        const cost = (await averageCosts(organizationId, [dup.id], tx)).get(dup.id);
        const unitCost = cost === undefined ? null : cost.toFixed(4);
        posted = await postStockInTx(tx, {
          organizationId,
          actorUserId: input.actorUserId,
          type: "ADJUSTMENT",
          idempotencyKey: `merge:${dup.id}:${target.id}`,
          reference: dup.sku,
          reason: `Merged duplicate ${dup.name} (${dup.sku}) into ${target.name} (${target.sku})`,
          audit: input.audit,
          lines: stock.flatMap((b) => {
            const qty = toMilli(b.onHand) ?? 0;
            return [
              { itemId: dup.id, fromLocationId: b.locationId, enteredQuantity: qty, enteredUnitId: dup.baseUnitId, unitCost },
              { itemId: target.id, toLocationId: b.locationId, enteredQuantity: qty, enteredUnitId: target.baseUnitId, unitCost },
            ];
          }),
        });
      }

      // Supplier links: move the ones the kept item lacks; keep its own preferred supplier.
      const [dupLinks, targetLinks] = await Promise.all([
        tx.inventoryItemSupplier.findMany({ where: { itemId: dup.id } }),
        tx.inventoryItemSupplier.findMany({ where: { itemId: target.id }, select: { supplierId: true, isPreferred: true } }),
      ]);
      const has = new Set(targetLinks.map((l) => l.supplierId));
      const targetHasPreferred = targetLinks.some((l) => l.isPreferred);
      for (const link of dupLinks) {
        if (has.has(link.supplierId)) continue;
        await tx.inventoryItemSupplier.update({ where: { id: link.id }, data: { itemId: target.id, isPreferred: link.isPreferred && !targetHasPreferred } });
      }

      // What is on order for the duplicate arrives as the kept item, when both are counted the same way.
      if (dup.baseUnitId === target.baseUnitId) await tx.registryRequisitionLine.updateMany({ where: { inventoryItemId: dup.id }, data: { inventoryItemId: target.id } });
      await tx.inventoryItem.update({ where: { id: dup.id }, data: { status: "ARCHIVED", archivedAt: new Date(), mergedIntoId: target.id } });
      const moved = stock.reduce((sum, b) => sum + (toMilli(b.onHand) ?? 0), 0);
      for (const [entityId, description] of [
        [dup.id, `Merged ${dup.name} (${dup.sku}) into ${target.name} (${target.sku})${posted ? `; stock moved by ${posted.number}` : ""}.`],
        [target.id, `${dup.name} (${dup.sku}) merged into this item${posted ? `; stock moved by ${posted.number}` : ""}.`],
      ] as const) {
        await recordAuditEvent(tx, {
          userId: input.actorUserId,
          organizationId,
          moduleKey: "assets",
          action: "INVENTORY_ITEM_MERGED",
          entityType: "InventoryItem",
          entityId,
          description,
          newValues: { duplicate: dup.sku, kept: target.sku, movedQuantity: moved / 1000, movement: posted?.number ?? null },
          ...(input.audit ?? {}),
        });
      }
      return { moved, movementId: posted?.transactionId ?? null, movementNumber: posted?.number ?? null, targetName: target.name };
    },
    { timeout: 30_000, maxWait: 10_000 },
  );
}
