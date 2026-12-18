"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireConsumablesActor } from "@/src/modules/consumables/data/consumables-access";
import { stockKey } from "@/src/modules/consumables/lib/stock-keys";
import { parseMoney, parseWhole } from "@/src/modules/consumables/lib/consumable-rules";
import { loadUnitCosts } from "@/src/modules/consumables/data/stock-facts";
import { notifyLowStockAfterChange } from "@/src/modules/consumables/services/notify-low-stock";

export type StockFormState = {
  status: "idle" | "error" | "success";
  message: string;
  /** Movement ids written, for follow-up links. */
  ids?: string[];
};

type Tx = Prisma.TransactionClient;

class StockError extends Error {}

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

/** A YYYY-MM-DD day (Trinidad date chosen in the form) as noon UTC, so the day never shifts; today when blank. */
function occurredAt(formData: FormData): Date | null {
  const value = text(formData, "occurredOn");
  if (!value) return new Date();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.getTime() > Date.now() + 86_400_000) return null;
  // Today keeps the time of day, so today's movements sort in the order they happened.
  if (value === new Date().toISOString().slice(0, 10)) return new Date();
  return date;
}

type LineInput = { itemId: string; quantity: number; unitCost: number | null; expiresOn: string | null; orderLineId: string | null };

function parseLines(formData: FormData, { withCost = false } = {}): LineInput[] | string {
  const raw = formData.get("lines");
  if (typeof raw !== "string") return "Add at least one item.";
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return "The item list could not be read. Reload the page and try again.";
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return "Add at least one item.";
  const lines: LineInput[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") return "The item list could not be read.";
    const e = entry as Record<string, unknown>;
    const itemId = typeof e.itemId === "string" ? e.itemId : "";
    const quantity = parseWhole(String(e.quantity ?? ""), { min: 1, max: 100_000 });
    if (!itemId) return "Choose an item on every line.";
    if (quantity === null) return "Each quantity must be a whole number of at least 1.";
    const unitCost = withCost && e.unitCost !== "" && e.unitCost != null ? parseMoney(String(e.unitCost)) : null;
    if (withCost && e.unitCost !== "" && e.unitCost != null && unitCost === null) return "A unit cost is not a valid amount.";
    const expiresOn = typeof e.expiresOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.expiresOn) ? e.expiresOn : null;
    const orderLineId = typeof e.orderLineId === "string" && e.orderLineId ? e.orderLineId : null;
    lines.push({ itemId, quantity, unitCost, expiresOn, orderLineId });
  }
  const ids = lines.map((l) => `${l.itemId}:${l.orderLineId ?? ""}`);
  if (new Set(ids).size !== ids.length) return "An item is listed twice. Put it on one line with the total.";
  return lines;
}

/** Lock each item+store in a fixed order, so two people issuing the same toner wait for each other. */
async function lockStock(tx: Tx, organizationId: string, pairs: { itemId: string; locationId: string }[]) {
  const keys = [...new Set(pairs.map((p) => stockKey(p.itemId, p.locationId)))].sort();
  for (const key of keys) await lockAdvisoryXact(tx, "consumable-stock", organizationId, key);
}

async function onHandIn(tx: Tx, organizationId: string, itemId: string, locationId: string): Promise<number> {
  const sum = await tx.consumableMovement.aggregate({
    where: { organizationId, itemId, locationId },
    _sum: { quantity: true },
  });
  return sum._sum.quantity ?? 0;
}

async function loadItems(tx: Tx, organizationId: string, ids: string[]) {
  const items = await tx.consumableItem.findMany({
    where: { organizationId, id: { in: ids } },
    select: { id: true, name: true, unit: true, isActive: true },
  });
  if (items.length !== new Set(ids).size) throw new StockError("An item was not found. Reload the page and try again.");
  return new Map(items.map((i) => [i.id, i]));
}

/** Average cost now, stamped on stock going out so reports keep the value it had on the day. */
async function costsNow(organizationId: string, itemIds: string[]): Promise<Map<string, number | null>> {
  const items = await prisma.consumableItem.findMany({ where: { organizationId, id: { in: itemIds } }, select: { id: true, standardCost: true } });
  return loadUnitCosts(organizationId, items);
}

async function requireStore(organizationId: string, locationId: string | null) {
  if (!locationId) throw new StockError("Choose a store.");
  const location = await prisma.location.findFirst({ where: { id: locationId, organizationId }, select: { id: true, name: true } });
  if (!location) throw new StockError("That store was not found.");
  return location;
}

function revalidateStock(itemIds: string[], assetId?: string | null) {
  revalidatePath("/assets/consumables");
  for (const id of new Set(itemIds)) revalidatePath(`/assets/consumables/${id}`);
  if (assetId) revalidatePath(`/assets/${assetId}`);
}

function fail(error: unknown, fallback: string): StockFormState {
  if (error instanceof StockError) return { status: "error", message: error.message };
  console.error(fallback, error);
  return { status: "error", message: fallback };
}

const ISSUE_TARGETS = ["MACHINE", "PERSON", "DEPARTMENT", "NONE"] as const;

/**
 * Issue supplies out of a store: to a machine (the toner case), a person or a
 * department. The department charged is the machine's (else its holder's) or
 * the person's on the day, so usage reports stay right after people move.
 */
export async function issueStock(_prev: StockFormState, formData: FormData): Promise<StockFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const { organizationId, userId } = actor;
  try {
    const target = text(formData, "target") ?? "MACHINE";
    if (!(ISSUE_TARGETS as readonly string[]).includes(target)) throw new StockError("Choose who or what it is for.");
    const lines = parseLines(formData);
    if (typeof lines === "string") throw new StockError(lines);
    const store = await requireStore(organizationId, text(formData, "locationId"));
    const when = occurredAt(formData);
    if (!when) throw new StockError("Enter a valid date, not in the future.");
    const meterReading = text(formData, "meterReading") ? parseWhole(formData.get("meterReading"), { max: 1_000_000_000 }) : null;
    if (text(formData, "meterReading") && meterReading === null) throw new StockError("The page count must be a whole number.");
    const note = text(formData, "note");
    const ticketId = text(formData, "ticketId");
    const kitId = text(formData, "kitId");

    let assetId: string | null = null;
    const employeeId = text(formData, "employeeId");
    let departmentId: string | null = null;
    let targetLabel = "";

    if (target === "MACHINE") {
      assetId = text(formData, "assetId");
      if (!assetId) throw new StockError("Choose the machine.");
      const asset = await prisma.asset.findFirst({
        where: { AND: [await assetWhereFor("view"), { id: assetId, organizationId, archivedAt: null }] },
        select: {
          id: true,
          assetNumber: true,
          manufacturer: true,
          modelName: true,
          responsibleDepartmentId: true,
          assignedEmployee: { select: { departmentId: true } },
        },
      });
      if (!asset) throw new StockError("That machine was not found.");
      departmentId = asset.responsibleDepartmentId ?? asset.assignedEmployee?.departmentId ?? null;
      targetLabel = asset.assetNumber;
    } else if (target === "PERSON") {
      if (!employeeId) throw new StockError("Choose the person.");
    } else if (target === "DEPARTMENT") {
      departmentId = text(formData, "departmentId");
      if (!departmentId) throw new StockError("Choose the department.");
      const dept = await prisma.department.findFirst({ where: { id: departmentId, organizationId }, select: { name: true } });
      if (!dept) throw new StockError("That department was not found.");
      targetLabel = dept.name;
    }
    if (employeeId) {
      const person = await prisma.employee.findFirst({
        where: { id: employeeId, organizationId, deletedAt: null },
        select: { firstName: true, lastName: true, departmentId: true },
      });
      if (!person) throw new StockError("That person was not found.");
      if (target === "PERSON") {
        departmentId = person.departmentId;
        targetLabel = `${person.firstName} ${person.lastName}`;
      }
    }
    if (target === "NONE") targetLabel = "general use";
    if (ticketId) {
      const ticket = await prisma.helpDeskTicket.findFirst({ where: { id: ticketId, organizationId }, select: { id: true } });
      if (!ticket) throw new StockError("That request was not found.");
    }

    const audit = await getAuditRequestMetadata(formData);
    const costs = await costsNow(organizationId, lines.map((l) => l.itemId));
    const ids = await prisma.$transaction(async (tx) => {
      const items = await loadItems(tx, organizationId, lines.map((l) => l.itemId));
      await lockStock(tx, organizationId, lines.map((l) => ({ itemId: l.itemId, locationId: store.id })));
      const written: string[] = [];
      for (const line of lines) {
        const item = items.get(line.itemId)!;
        const have = await onHandIn(tx, organizationId, line.itemId, store.id);
        if (have < line.quantity) {
          throw new StockError(`Only ${have} of ${item.name} in ${store.name}. Receive more or issue fewer.`);
        }
        const row = await tx.consumableMovement.create({
          data: {
            organizationId,
            itemId: line.itemId,
            locationId: store.id,
            kind: "ISSUE",
            quantity: -line.quantity,
            unitCost: costs.get(line.itemId) ?? null,
            assetId,
            employeeId,
            departmentId,
            meterReading,
            note,
            ticketId,
            kitId,
            occurredAt: when,
            createdByUserId: userId,
          },
          select: { id: true },
        });
        written.push(row.id);
      }
      await recordAuditEvent(tx, {
        userId,
        organizationId,
        moduleKey: "assets",
        action: "CONSUMABLES_ISSUED",
        entityType: "ConsumableMovement",
        entityId: written[0],
        description: `Issued ${lines.map((l) => `${l.quantity} × ${items.get(l.itemId)!.name}`).join(", ")} from ${store.name} to ${targetLabel || "a person"}.`,
        newValues: { target, assetId, employeeId, departmentId, locationId: store.id, lines, meterReading, ticketId, kitId },
        ...audit,
      });
      if (ticketId) {
        await tx.helpDeskMessage.create({
          data: {
            ticketId,
            authorUserId: userId,
            kind: "EVENT",
            eventType: "SUPPLIES_ISSUED",
            body: `Issued ${lines.map((l) => `${l.quantity} × ${items.get(l.itemId)!.name}`).join(", ")}.`,
            visibleToRequester: true,
          },
        });
        await tx.helpDeskTicket.update({ where: { id: ticketId }, data: { lastActivityAt: new Date() } });
      }
      return written;
    });

    revalidateStock(lines.map((l) => l.itemId), assetId);
    if (ticketId) revalidatePath(`/messages`);
    await notifyLowStockAfterChange(organizationId, lines.map((l) => ({ itemId: l.itemId, locationId: store.id })));
    const count = lines.reduce((sum, l) => sum + l.quantity, 0);
    return { status: "success", message: `Issued ${count} item${count === 1 ? "" : "s"}.`, ids };
  } catch (error) {
    return fail(error, "The items could not be issued. Try again.");
  }
}

/**
 * Receive supplies into a store, optionally against an order. Prices on the
 * lines feed average cost and price history; a delivery short of the order
 * leaves the rest on order.
 */
export async function receiveStock(_prev: StockFormState, formData: FormData): Promise<StockFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const { organizationId, userId } = actor;
  try {
    const lines = parseLines(formData, { withCost: true });
    if (typeof lines === "string") throw new StockError(lines);
    const store = await requireStore(organizationId, text(formData, "locationId"));
    const when = occurredAt(formData);
    if (!when) throw new StockError("Enter a valid date, not in the future.");
    const supplierId = text(formData, "supplierId");
    if (supplierId) {
      const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, organizationId }, select: { id: true } });
      if (!supplier) throw new StockError("That supplier was not found.");
    }
    const reference = text(formData, "reference");
    const orderId = text(formData, "orderId");
    const audit = await getAuditRequestMetadata(formData);

    const ids = await prisma.$transaction(async (tx) => {
      const items = await loadItems(tx, organizationId, lines.map((l) => l.itemId));
      let orderLines = new Map<string, { id: string; itemId: string }>();
      if (orderId) {
        await lockAdvisoryXact(tx, "consumable-order", organizationId, orderId);
        const order = await tx.consumableOrder.findFirst({
          where: { id: orderId, organizationId },
          select: { status: true, locationId: true, lines: { select: { id: true, itemId: true } } },
        });
        if (!order) throw new StockError("That order was not found.");
        if (!["APPROVED", "ORDERED"].includes(order.status)) throw new StockError("Only an approved or ordered order can be received.");
        if (order.locationId !== store.id) throw new StockError("This order is delivered to another store.");
        orderLines = new Map(order.lines.map((l) => [l.id, l]));
      }
      const written: string[] = [];
      for (const line of lines) {
        if (line.orderLineId && orderLines.get(line.orderLineId)?.itemId !== line.itemId) {
          throw new StockError("A line does not belong to this order.");
        }
        const row = await tx.consumableMovement.create({
          data: {
            organizationId,
            itemId: line.itemId,
            locationId: store.id,
            kind: "RECEIVE",
            quantity: line.quantity,
            unitCost: line.unitCost,
            supplierId,
            reference,
            orderLineId: line.orderLineId,
            expiresOn: line.expiresOn ? new Date(`${line.expiresOn}T00:00:00Z`) : null,
            occurredAt: when,
            createdByUserId: userId,
          },
          select: { id: true },
        });
        written.push(row.id);
      }
      if (orderId) {
        // Fully received closes the order; anything short stays on order.
        const [ordered, received] = await Promise.all([
          tx.consumableOrderLine.findMany({ where: { orderId }, select: { id: true, quantity: true } }),
          tx.consumableMovement.groupBy({
            by: ["orderLineId"],
            where: { organizationId, kind: "RECEIVE", orderLine: { orderId } },
            _sum: { quantity: true },
          }),
        ]);
        const got = new Map(received.map((r) => [r.orderLineId, r._sum.quantity ?? 0]));
        const complete = ordered.every((l) => (got.get(l.id) ?? 0) >= l.quantity);
        await tx.consumableOrder.update({
          where: { id: orderId },
          data: complete ? { status: "RECEIVED", closedAt: new Date() } : { status: "ORDERED" },
        });
      }
      await recordAuditEvent(tx, {
        userId,
        organizationId,
        moduleKey: "assets",
        action: "CONSUMABLES_RECEIVED",
        entityType: "ConsumableMovement",
        entityId: written[0],
        description: `Received ${lines.map((l) => `${l.quantity} × ${items.get(l.itemId)!.name}`).join(", ")} into ${store.name}${reference ? ` (ref ${reference})` : ""}.`,
        newValues: { locationId: store.id, supplierId, reference, orderId, lines },
        ...audit,
      });
      return written;
    });

    revalidateStock(lines.map((l) => l.itemId));
    if (orderId) revalidatePath(`/assets/consumables/orders/${orderId}`);
    revalidatePath("/assets/consumables/reorder");
    const count = lines.reduce((sum, l) => sum + l.quantity, 0);
    return { status: "success", message: `Received ${count} item${count === 1 ? "" : "s"} into ${store.name}.`, ids };
  } catch (error) {
    return fail(error, "The delivery could not be saved. Try again.");
  }
}

const ADJUST_KINDS = ["ADJUST", "WRITE_OFF", "TRANSFER", "RETURN"] as const;

/**
 * Every other stock change on one item: correct the count, write off,
 * move between stores, or take back something issued.
 */
export async function adjustStock(_prev: StockFormState, formData: FormData): Promise<StockFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  const { organizationId, userId } = actor;
  try {
    const kind = text(formData, "kind");
    if (!kind || !(ADJUST_KINDS as readonly string[]).includes(kind)) throw new StockError("Choose what happened.");
    const itemId = text(formData, "itemId");
    if (!itemId) throw new StockError("Choose the item.");
    const store = await requireStore(organizationId, text(formData, "locationId"));
    const quantity = parseWhole(formData.get("quantity"), { min: 1, max: 100_000 });
    if (quantity === null) throw new StockError("Enter how many, a whole number of at least 1.");
    const when = occurredAt(formData);
    if (!when) throw new StockError("Enter a valid date, not in the future.");
    const reason = text(formData, "reason");
    const note = text(formData, "note");
    if ((kind === "ADJUST" || kind === "WRITE_OFF") && !reason) throw new StockError("Give a reason.");
    const direction = text(formData, "direction") === "down" ? -1 : 1;
    let toStore: { id: string; name: string } | null = null;
    if (kind === "TRANSFER") {
      toStore = await requireStore(organizationId, text(formData, "toLocationId"));
      if (toStore.id === store.id) throw new StockError("Choose a different store to move it to.");
    }
    let assetId = text(formData, "assetId");
    if (kind === "RETURN" && assetId) {
      const asset = await prisma.asset.findFirst({
        where: { AND: [await assetWhereFor("view"), { id: assetId, organizationId }] },
        select: { id: true },
      });
      if (!asset) throw new StockError("That machine was not found.");
    } else if (kind !== "RETURN") {
      assetId = null;
    }
    const employeeId = kind === "RETURN" ? text(formData, "employeeId") : null;
    const audit = await getAuditRequestMetadata(formData);
    const unitCost = (await costsNow(organizationId, [itemId])).get(itemId) ?? null;

    const ids = await prisma.$transaction(async (tx) => {
      const items = await loadItems(tx, organizationId, [itemId]);
      const item = items.get(itemId)!;
      await lockStock(tx, organizationId, [
        { itemId, locationId: store.id },
        ...(toStore ? [{ itemId, locationId: toStore.id }] : []),
      ]);
      const outgoing = kind === "WRITE_OFF" || kind === "TRANSFER" || (kind === "ADJUST" && direction < 0);
      if (outgoing) {
        const have = await onHandIn(tx, organizationId, itemId, store.id);
        if (have < quantity) throw new StockError(`Only ${have} of ${item.name} in ${store.name}.`);
      }
      const base = { organizationId, itemId, reason, note, unitCost, occurredAt: when, createdByUserId: userId };
      const written: string[] = [];
      if (kind === "TRANSFER" && toStore) {
        const transferId = crypto.randomUUID();
        const out = await tx.consumableMovement.create({
          data: { ...base, locationId: store.id, kind: "TRANSFER_OUT", quantity: -quantity, transferId },
          select: { id: true },
        });
        const into = await tx.consumableMovement.create({
          data: { ...base, locationId: toStore.id, kind: "TRANSFER_IN", quantity, transferId },
          select: { id: true },
        });
        written.push(out.id, into.id);
      } else {
        const signed = kind === "WRITE_OFF" ? -quantity : kind === "RETURN" ? quantity : direction * quantity;
        let departmentId: string | null = null;
        if (kind === "RETURN") {
          // Charge the return back to whoever the last issue of it to this machine or person was charged to.
          const last = await tx.consumableMovement.findFirst({
            where: { organizationId, itemId, kind: "ISSUE", ...(assetId ? { assetId } : employeeId ? { employeeId } : {}) },
            orderBy: { occurredAt: "desc" },
            select: { departmentId: true },
          });
          departmentId = last?.departmentId ?? null;
        }
        const row = await tx.consumableMovement.create({
          data: { ...base, locationId: store.id, kind, quantity: signed, assetId, employeeId, departmentId },
          select: { id: true },
        });
        written.push(row.id);
      }
      await recordAuditEvent(tx, {
        userId,
        organizationId,
        moduleKey: "assets",
        action: `CONSUMABLES_${kind}`,
        entityType: "ConsumableMovement",
        entityId: written[0],
        description:
          kind === "TRANSFER"
            ? `Moved ${quantity} × ${item.name} from ${store.name} to ${toStore!.name}.`
            : kind === "WRITE_OFF"
              ? `Wrote off ${quantity} × ${item.name} in ${store.name}: ${reason}.`
              : kind === "RETURN"
                ? `Took back ${quantity} × ${item.name} into ${store.name}.`
                : `Adjusted ${item.name} in ${store.name} by ${direction * quantity}: ${reason}.`,
        newValues: { kind, itemId, locationId: store.id, toLocationId: toStore?.id ?? null, quantity, direction, reason, note, assetId, employeeId },
        ...audit,
      });
      return written;
    });

    revalidateStock([itemId], assetId);
    await notifyLowStockAfterChange(organizationId, [{ itemId, locationId: store.id }]);
    return { status: "success", message: "Stock updated.", ids };
  } catch (error) {
    return fail(error, "The stock change could not be saved. Try again.");
  }
}
