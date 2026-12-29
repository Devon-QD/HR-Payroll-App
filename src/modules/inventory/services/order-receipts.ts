import type { Prisma } from "@/generated/prisma/client";
import { FormError } from "@/src/modules/inventory/lib/form-state";
import { shareArrivals } from "@/src/modules/inventory/lib/on-order";
import { STANDING_RECEIPTS } from "@/src/modules/inventory/lib/order-receipt-where";

type Tx = Prisma.TransactionClient;

const GONE = "This order can no longer be received. Open On order again to see what changed.";

const total = (receipts: { quantity: Prisma.Decimal }[]) => receipts.reduce((n, r) => n + Math.round(r.quantity.toNumber() * 1000), 0) / 1000;

/** One delivery at a time for an order, so two people can't both record the same boxes. */
async function lockOrder(tx: Tx, organizationId: string, recordId: string) {
  await tx.$queryRaw`SELECT "recordId" FROM "core"."registry_requisitions" WHERE "recordId" = ${recordId} FOR UPDATE`;
  const order = await tx.registryRequisition.findFirst({
    where: { recordId, organizationId, status: "APPROVED", record: { deletedAt: null, issuanceStatus: { notIn: ["CANCELLED", "VOIDED"] } } },
    select: {
      record: { select: { referenceNumber: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { id: true, description: true, quantity: true, isEquipment: true, closedAt: true, inventoryItemId: true, receipts: { where: STANDING_RECEIPTS, select: { quantity: true } } } },
    },
  });
  if (!order) throw new FormError(GONE);
  return {
    reference: order.record.referenceNumber ?? "Draft",
    lines: order.lines.map((l) => ({
      id: l.id,
      name: l.description,
      itemId: l.inventoryItemId,
      isEquipment: l.isEquipment,
      ordered: l.quantity.toNumber(),
      arrived: total(l.receipts),
      closed: l.closedAt !== null,
    })),
  };
}

const logArrival = (tx: Tx, organizationId: string, userId: string, recordId: string, message: string) =>
  tx.registryRecordActivity.create({ data: { organizationId, recordId, kind: "REQUISITION_RECEIVED", message: message.slice(0, 1000), userId } });

/**
 * Supplies from an order: the stock receipt just posted, set against the
 * order's lines. `seen` is what had arrived when the form was opened.
 */
export async function recordSuppliesArrival(tx: Tx, input: { organizationId: string; userId: string; recordId: string; seen: string | null; post: () => Promise<{ transactionId: string; number: string; replayed: boolean }> }) {
  const order = await lockOrder(tx, input.organizationId, input.recordId);
  const posted = await input.post();
  // The same form sent twice: it was recorded the first time.
  if (posted.replayed) return posted;
  if (input.seen !== null && input.seen !== arrivedMark(order.lines)) {
    throw new FormError("Someone else has just received part of this order. Refresh the page to see what is still to come.");
  }
  const came = await tx.inventoryTransactionLine.findMany({ where: { transactionId: posted.transactionId }, select: { itemId: true, quantity: true } });
  const shared = shareArrivals(came.map((l) => ({ itemId: l.itemId, quantity: l.quantity.toNumber() })), order.lines);
  if (shared.length === 0) throw new FormError("Nothing here is on this order. Add what arrived, or receive it without the order.", "lines");
  await tx.inventoryOrderReceipt.createMany({
    data: shared.map((s) => ({ organizationId: input.organizationId, lineId: s.lineId, quantity: s.quantity, transactionId: posted.transactionId, receivedByUserId: input.userId })),
  });
  await logArrival(tx, input.organizationId, input.userId, input.recordId, `Delivery received as ${posted.number}: ${shared.map((s) => `${s.quantity} × ${order.lines.find((l) => l.id === s.lineId)!.name}`).join(", ")}`);
  return posted;
}

/** What has arrived on every supplies line of an order, for the mark. */
export async function orderArrivals(recordId: string) {
  const { prisma } = await import("@/lib/prisma");
  const lines = await prisma.registryRequisitionLine.findMany({ where: { recordId }, select: { id: true, inventoryItemId: true, receipts: { where: STANDING_RECEIPTS, select: { quantity: true } } } });
  return lines.map((l) => ({ id: l.id, itemId: l.inventoryItemId, arrived: total(l.receipts) }));
}

/** Changes whenever supplies on the order arrive or a receipt is undone. */
export function arrivedMark(lines: readonly { itemId: string | null; id: string; arrived: number }[]): string {
  return lines
    .filter((l) => l.itemId !== null)
    .map((l) => `${l.id}:${l.arrived}`)
    .sort()
    .join("|");
}

/**
 * Equipment from an order: an entry waiting for a second person. Sent again
 * after a correction, the same receipt follows the new count.
 */
export async function recordEquipmentArrival(tx: Tx, input: { organizationId: string; userId: string; lineId: string | null; draftId: string; quantity: number }) {
  const existing = await tx.inventoryOrderReceipt.findFirst({ where: { draftId: input.draftId }, select: { id: true } });
  if (existing) {
    await tx.inventoryOrderReceipt.update({ where: { id: existing.id }, data: { quantity: input.quantity } });
    return;
  }
  if (!input.lineId) return;
  const line = await tx.registryRequisitionLine.findFirst({ where: { id: input.lineId, isEquipment: true, requisition: { organizationId: input.organizationId } }, select: { recordId: true } });
  if (!line) throw new FormError(GONE);
  const order = await lockOrder(tx, input.organizationId, line.recordId);
  const own = order.lines.find((l) => l.id === input.lineId)!;
  if (own.closed) throw new FormError(GONE);
  await tx.inventoryOrderReceipt.create({ data: { organizationId: input.organizationId, lineId: own.id, quantity: input.quantity, draftId: input.draftId, receivedByUserId: input.userId } });
  await logArrival(tx, input.organizationId, input.userId, line.recordId, `Equipment entered for review: ${input.quantity} × ${own.name}`);
}

/** "The rest isn't coming", or it is after all. */
export async function setLineClosed(tx: Tx, input: { organizationId: string; userId: string; lineId: string; recordId: string; closed: boolean }) {
  const order = await lockOrder(tx, input.organizationId, input.recordId);
  const line = order.lines.find((l) => l.id === input.lineId);
  if (!line) throw new FormError(GONE);
  if (line.closed === input.closed) return { reference: order.reference, name: line.name };
  await tx.registryRequisitionLine.update({ where: { id: line.id }, data: input.closed ? { closedAt: new Date(), closedByUserId: input.userId } : { closedAt: null, closedByUserId: null } });
  await logArrival(tx, input.organizationId, input.userId, input.recordId, input.closed ? `The rest of ${line.name} is not coming (${line.arrived} of ${line.ordered} arrived)` : `${line.name} is on order again`);
  return { reference: order.reference, name: line.name };
}
