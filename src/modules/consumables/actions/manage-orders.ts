"use server";

import { revalidatePath } from "next/cache";

import { NotificationSeverity, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireConsumablesActor } from "@/src/modules/consumables/data/consumables-access";
import { getConsumablesSettings } from "@/src/modules/consumables/data/consumables-settings";
import { parseMoney, parseWhole } from "@/src/modules/consumables/lib/consumable-rules";
import { orderTotal } from "@/src/modules/consumables/lib/order-rules";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type OrderFormState = { status: "idle" | "error" | "success"; message: string; orderIds?: string[] };

class OrderError extends Error {}

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

function refresh(orderId?: string) {
  revalidatePath("/assets/consumables");
  revalidatePath("/assets/consumables/reorder");
  if (orderId) revalidatePath(`/assets/consumables/orders/${orderId}`);
  revalidatePath("/");
}

async function audit(
  formData: FormData,
  actor: { userId: string; organizationId: string },
  action: string,
  entityId: string,
  description: string,
  newValues?: Prisma.InputJsonValue,
) {
  await recordAuditEvent(prisma, {
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: "assets",
    action,
    entityType: "ConsumableOrder",
    entityId,
    description,
    newValues,
    ...(await getAuditRequestMetadata(formData)),
  });
}

/** RO-2026-0007: the next number this year, under the order-number lock. */
async function nextOrderNumber(tx: Prisma.TransactionClient, organizationId: string): Promise<string> {
  await lockAdvisoryXact(tx, "consumable-order-number", organizationId);
  const year = new Date().getUTCFullYear();
  const prefix = `RO-${year}-`;
  const last = await tx.consumableOrder.findFirst({
    where: { organizationId, number: { startsWith: prefix } },
    orderBy: { number: "desc" },
    select: { number: true },
  });
  const n = last ? Number(last.number.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(n).padStart(4, "0")}`;
}

async function tellApprovers(organizationId: string, order: { id: string; number: string; total: number }, requestedBy: string) {
  try {
    const recipients = (await resolveRecipientsByPermissions(organizationId, ["consumables.manage"])).filter((r) => r.userId !== requestedBy);
    if (recipients.length === 0) return;
    await createSystemNotification({
      title: `Supply order ${order.number} to approve`,
      message: `An order for TT$${order.total.toFixed(2)} needs a second person to approve it.`,
      severity: NotificationSeverity.INFORMATION,
      moduleKey: "assets",
      actionUrl: `/assets/consumables/orders/${order.id}`,
      relatedType: "ConsumableOrder",
      relatedId: order.id,
      recipients,
    });
  } catch (error) {
    console.error("Order approval notice failed", error);
  }
}

async function tellRequester(order: { id: string; number: string; requestedByUserId: string; organizationId: string }, approved: boolean, note: string | null) {
  try {
    await createSystemNotification({
      title: approved ? `Supply order ${order.number} approved` : `Supply order ${order.number} not approved`,
      message: approved ? "It can be sent to the supplier now." : note ? `Reason: ${note}` : "Open it to see who decided.",
      severity: approved ? NotificationSeverity.SUCCESS : NotificationSeverity.WARNING,
      moduleKey: "assets",
      actionUrl: `/assets/consumables/orders/${order.id}`,
      relatedType: "ConsumableOrder",
      relatedId: order.id,
      recipients: [{ userId: order.requestedByUserId }],
    });
  } catch (error) {
    console.error("Order decision notice failed", error);
  }
}

type DraftLine = { itemId: string; locationId: string; supplierId: string; quantity: number; unitPrice: number | null };

/**
 * Creates orders from the reorder list: one per supplier and store. Orders at
 * or under the automatic-approval limit are approved straight away; others
 * wait for a second person who manages supplies.
 */
export async function createOrders(_prev: OrderFormState, formData: FormData): Promise<OrderFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const raw = formData.get("lines");
  let parsed: unknown;
  try {
    parsed = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return { status: "error", message: "Tick at least one line to order." };
  const lines: DraftLine[] = [];
  for (const entry of parsed) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const quantity = parseWhole(String(e.quantity ?? ""));
    const priceGiven = !(e.unitPrice === null || e.unitPrice === undefined || String(e.unitPrice).trim() === "");
    const price = priceGiven ? parseMoney(String(e.unitPrice)) : null;
    if (typeof e.itemId !== "string" || typeof e.locationId !== "string") return { status: "error", message: "The order lines could not be read." };
    if (typeof e.supplierId !== "string" || !e.supplierId) return { status: "error", message: "Choose a supplier for every ticked line." };
    if (quantity === null || quantity <= 0) return { status: "error", message: "Every ticked line needs a quantity of at least 1." };
    if (priceGiven && price === null) return { status: "error", message: "A price could not be read." };
    lines.push({ itemId: e.itemId, locationId: e.locationId, supplierId: e.supplierId, quantity, unitPrice: price });
  }
  const note = text(formData, "note");
  const settings = await getConsumablesSettings(actor.organizationId);

  const groups = new Map<string, DraftLine[]>();
  for (const line of lines) {
    const key = `${line.supplierId}|${line.locationId}`;
    const group = groups.get(key) ?? [];
    if (group.some((g) => g.itemId === line.itemId)) return { status: "error", message: "An item appears twice for the same supplier and store." };
    group.push(line);
    groups.set(key, group);
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const itemIds = [...new Set(lines.map((l) => l.itemId))];
      const [items, suppliers, stores] = await Promise.all([
        tx.consumableItem.findMany({ where: { organizationId: actor.organizationId, id: { in: itemIds }, isActive: true }, select: { id: true, vendorSupplied: true } }),
        tx.supplier.findMany({ where: { organizationId: actor.organizationId, id: { in: [...new Set(lines.map((l) => l.supplierId))] }, isActive: true }, select: { id: true } }),
        tx.consumableStore.findMany({ where: { organizationId: actor.organizationId, locationId: { in: [...new Set(lines.map((l) => l.locationId))] } }, select: { locationId: true } }),
      ]);
      if (items.length !== itemIds.length) throw new OrderError("An item is no longer stocked. Reload the page.");
      if (items.some((i) => i.vendorSupplied)) throw new OrderError("Vendor-supplied items are not ordered here.");
      const supplierOk = new Set(suppliers.map((s) => s.id));
      const storeOk = new Set(stores.map((s) => s.locationId));
      const out: { id: string; number: string; total: number; status: string }[] = [];
      for (const group of groups.values()) {
        const [first] = group;
        if (!supplierOk.has(first.supplierId)) throw new OrderError("A supplier is no longer in use. Reload the page.");
        if (!storeOk.has(first.locationId)) throw new OrderError("A store is no longer in use. Reload the page.");
        const total = orderTotal(group.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice })));
        const autoApprove = settings.autoApproveUpTo > 0 && total <= settings.autoApproveUpTo;
        const now = new Date();
        const order = await tx.consumableOrder.create({
          data: {
            organizationId: actor.organizationId,
            number: await nextOrderNumber(tx, actor.organizationId),
            supplierId: first.supplierId,
            locationId: first.locationId,
            status: autoApprove ? "APPROVED" : "SUBMITTED",
            note,
            requestedByUserId: actor.userId,
            submittedAt: now,
            ...(autoApprove ? { decidedAt: now, decisionNote: `Approved automatically (up to TT$${settings.autoApproveUpTo.toFixed(2)})` } : {}),
            lines: { create: group.map((l) => ({ itemId: l.itemId, quantity: l.quantity, unitPrice: l.unitPrice })) },
          },
          select: { id: true, number: true, status: true },
        });
        out.push({ ...order, total });
      }
      return out;
    });
    for (const order of created) {
      await audit(formData, actor, "CONSUMABLE_ORDER_CREATED", order.id, `Created supply order ${order.number}`, { status: order.status, total: order.total });
      if (order.status === "SUBMITTED") await tellApprovers(actor.organizationId, order, actor.userId);
    }
    refresh();
    const waiting = created.filter((o) => o.status === "SUBMITTED").length;
    return {
      status: "success",
      orderIds: created.map((o) => o.id),
      message:
        created.length === 1
          ? `Order ${created[0].number} created${waiting ? ", waiting for approval" : " and approved"}.`
          : `${created.length} orders created${waiting ? `, ${waiting} waiting for approval` : ""}.`,
    };
  } catch (error) {
    if (error instanceof OrderError) return { status: "error", message: error.message };
    throw error;
  }
}

/** Approve or reject: someone who manages supplies, never the person who asked. */
export async function decideOrder(_prev: OrderFormState, formData: FormData): Promise<OrderFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const orderId = text(formData, "orderId");
  const decision = text(formData, "decision");
  const note = text(formData, "note");
  if (!orderId || (decision !== "approve" && decision !== "reject")) return { status: "error", message: "Choose approve or reject." };
  if (decision === "reject" && !note) return { status: "error", message: "Say why it is not approved, so the person who asked knows." };
  try {
    const order = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "consumable-order", actor.organizationId, orderId);
      const order = await tx.consumableOrder.findFirst({ where: { id: orderId, organizationId: actor.organizationId } });
      if (!order) throw new OrderError("This order no longer exists.");
      if (order.status !== "SUBMITTED") throw new OrderError("This order has already been decided.");
      if (order.requestedByUserId === actor.userId) throw new OrderError("Someone else has to approve an order you asked for.");
      return tx.consumableOrder.update({
        where: { id: order.id },
        data: {
          status: decision === "approve" ? "APPROVED" : "REJECTED",
          decidedByUserId: actor.userId,
          decidedAt: new Date(),
          decisionNote: note,
          ...(decision === "reject" ? { closedAt: new Date() } : {}),
        },
      });
    });
    await audit(formData, actor, decision === "approve" ? "CONSUMABLE_ORDER_APPROVED" : "CONSUMABLE_ORDER_REJECTED", order.id, `${decision === "approve" ? "Approved" : "Rejected"} supply order ${order.number}`, { note });
    await tellRequester(order, decision === "approve", note);
    refresh(order.id);
    return { status: "success", message: decision === "approve" ? `Order ${order.number} approved.` : `Order ${order.number} not approved.` };
  } catch (error) {
    if (error instanceof OrderError) return { status: "error", message: error.message };
    throw error;
  }
}

/** Sent to the supplier: records who placed it and when it should arrive (it goes on the calendar). */
export async function markOrderPlaced(_prev: OrderFormState, formData: FormData): Promise<OrderFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const orderId = text(formData, "orderId");
  const expected = text(formData, "expectedOn");
  if (!orderId) return { status: "error", message: "This order no longer exists." };
  if (expected && !/^\d{4}-\d{2}-\d{2}$/.test(expected)) return { status: "error", message: "The delivery date could not be read." };
  try {
    const order = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "consumable-order", actor.organizationId, orderId);
      const order = await tx.consumableOrder.findFirst({ where: { id: orderId, organizationId: actor.organizationId } });
      if (!order) throw new OrderError("This order no longer exists.");
      if (order.status !== "APPROVED" && order.status !== "ORDERED") throw new OrderError("Only an approved order can be sent to the supplier.");
      return tx.consumableOrder.update({
        where: { id: order.id },
        data: {
          status: "ORDERED",
          expectedOn: expected ? new Date(`${expected}T00:00:00Z`) : null,
          ...(order.status === "APPROVED" ? { orderedByUserId: actor.userId, orderedAt: new Date() } : {}),
        },
      });
    });
    await audit(formData, actor, "CONSUMABLE_ORDER_PLACED", order.id, `Sent supply order ${order.number} to the supplier`, { expectedOn: expected });
    refresh(order.id);
    return { status: "success", message: expected ? `Order ${order.number} placed. Expected ${expected}.` : `Order ${order.number} placed.` };
  } catch (error) {
    if (error instanceof OrderError) return { status: "error", message: error.message };
    throw error;
  }
}

/** Cancel an order, or what is still to come on one partly received. */
export async function cancelOrder(_prev: OrderFormState, formData: FormData): Promise<OrderFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const orderId = text(formData, "orderId");
  const reason = text(formData, "note");
  if (!orderId) return { status: "error", message: "This order no longer exists." };
  try {
    const order = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "consumable-order", actor.organizationId, orderId);
      const order = await tx.consumableOrder.findFirst({ where: { id: orderId, organizationId: actor.organizationId } });
      if (!order) throw new OrderError("This order no longer exists.");
      if (["RECEIVED", "CANCELLED", "REJECTED"].includes(order.status)) throw new OrderError("This order is already closed.");
      const received = await tx.consumableMovement.count({ where: { organizationId: actor.organizationId, kind: "RECEIVE", orderLine: { orderId } } });
      // Part received: what arrived stays; the order closes as received.
      return tx.consumableOrder.update({
        where: { id: order.id },
        data: {
          status: received ? "RECEIVED" : "CANCELLED",
          closedAt: new Date(),
          decisionNote: reason ? `${order.decisionNote ? `${order.decisionNote} · ` : ""}Cancelled: ${reason}` : order.decisionNote,
        },
      });
    });
    await audit(formData, actor, "CONSUMABLE_ORDER_CANCELLED", order.id, `Cancelled supply order ${order.number}`, { reason });
    refresh(order.id);
    return {
      status: "success",
      message: order.status === "RECEIVED" ? `Order ${order.number} closed. What arrived stays in stock.` : `Order ${order.number} cancelled.`,
    };
  } catch (error) {
    if (error instanceof OrderError) return { status: "error", message: error.message };
    throw error;
  }
}
