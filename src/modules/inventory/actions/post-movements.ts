"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { INVENTORY_DENIED, requireStockActor } from "@/src/modules/inventory/data/inventory-access";
import { movementIsWithin } from "@/src/modules/inventory/data/get-movements";
import { fail, FormError, text, type InventoryFormState } from "@/src/modules/inventory/lib/form-state";
import { isMovementKind, type MovementKind } from "@/src/modules/inventory/lib/movements";
import { unionWithin, type Within } from "@/src/modules/inventory/lib/stock-registers";
import { prepareMovement } from "@/src/modules/inventory/services/movement-form";
import { recordSuppliesArrival } from "@/src/modules/inventory/services/order-receipts";
import { reverseStock } from "@/src/modules/inventory/services/stock-engine";

const KIND_PERMISSIONS = {
  receive: ["inventory.receive"],
  issue: ["inventory.issue"],
  transfer: ["inventory.transfer"],
  return: ["inventory.issue", "inventory.receive"],
  adjust: ["inventory.adjust"],
  damaged: ["inventory.adjust"],
  expired: ["inventory.adjust"],
  writeoff: ["inventory.adjust"],
} as const;

const DONE: Record<MovementKind, (n: string) => string> = {
  receive: (n) => `Received: ${n}.`,
  issue: (n) => `Issued: ${n}.`,
  transfer: (n) => `Moved: ${n}.`,
  return: (n) => `Taken back: ${n}.`,
  adjust: (n) => `Corrected: ${n}.`,
  damaged: (n) => `Recorded as damaged: ${n}.`,
  expired: (n) => `Recorded as expired: ${n}.`,
  writeoff: (n) => `Written off: ${n}.`,
};

/**
 * Receive, issue, move or take back stock: one action for the four
 * everyday movements, posted through the stock engine (the only code that
 * changes balances). The form's key makes a double submit post once.
 */
export async function postMovement(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const kind = formData.get("kind");
  if (!isMovementKind(kind)) return { status: "error", message: "Something went wrong. Refresh the page and try again." };
  let actor: { userId: string; organizationId: string; within: Within } | null = null;
  for (const permission of KIND_PERMISSIONS[kind]) {
    const gate = await requireStockActor(permission);
    if (!gate.ok) continue;
    actor = { userId: gate.userId, organizationId: gate.organizationId, within: actor ? unionWithin(actor.within, gate.within) : gate.within };
    if (actor.within === null) break;
  }
  if (!actor) return { status: "error", message: INVENTORY_DENIED };

  try {
    const { userId, organizationId } = actor;
    const orderId = kind === "receive" ? text(formData, "orderId", 40) : null;
    if (orderId) await fillOrderedPrices(formData, organizationId, orderId);
    const write = await prepareMovement(formData, kind, actor);
    const result = await prisma.$transaction(
      (tx) => (orderId ? recordSuppliesArrival(tx, { organizationId, userId, recordId: orderId, seen: text(formData, "orderSeen", 8000), post: () => write(tx) }) : write(tx)),
      { timeout: 20_000 },
    );
    if (orderId) {
      revalidatePath("/assets/overview");
      revalidatePath(`/registry/${orderId}`);
      revalidatePath(`/registry/approvals/${orderId}`);
    }

    revalidatePath("/assets/inventory", "layout");
    return {
      status: "success",
      message: result.replayed ? `Already recorded as ${result.number}.` : DONE[kind](result.number),
      redirectTo: `/assets/inventory/movements/${result.transactionId}`,
    };
  } catch (error) {
    return fail(error, "The stock could not be recorded. Try again.");
  }
}

/** Lines from an order with no cost typed take the ordered price, so what stock is worth stays known. */
async function fillOrderedPrices(formData: FormData, organizationId: string, orderId: string) {
  const ordered = await prisma.registryRequisitionLine.findMany({
    where: { recordId: orderId, inventoryItemId: { not: null }, unitPrice: { gt: 0 }, requisition: { organizationId } },
    select: { inventoryItemId: true, unitPrice: true, inventoryItem: { select: { baseUnitId: true } } },
  });
  let lines: unknown;
  try {
    lines = JSON.parse(String(formData.get("lines") ?? ""));
  } catch {
    return; // prepareMovement says what is wrong
  }
  if (!Array.isArray(lines)) return;
  formData.set(
    "lines",
    JSON.stringify(
      lines.map((line) => {
        const own = ordered.find((o) => o.inventoryItemId === line?.itemId && o.inventoryItem?.baseUnitId === line?.unitId);
        return own && !line.unitCost ? { ...line, unitCost: own.unitPrice.toString() } : line;
      }),
    ),
  );
}

/**
 * Undo a posted movement by posting its mirror (the original stays as it
 * was, linked to the reversal). Refused when the stock has since moved on.
 */
export async function reverseMovement(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const gate = await requireStockActor("inventory.adjust");
  if (!gate.ok) return { status: "error", message: gate.message };
  try {
    const transactionId = text(formData, "transactionId", 40);
    if (!transactionId) throw new FormError("Something went wrong. Refresh the page and try again.");
    // Every line, also the ones they are not shown, must be stock their register looks after.
    if (!(await movementIsWithin(gate.organizationId, transactionId, gate.within))) return { status: "error", message: INVENTORY_DENIED };
    const reason = text(formData, "reason", 300);
    if (!reason) throw new FormError("Give the reason for reversing it.", "reason");
    const result = await reverseStock({
      organizationId: gate.organizationId,
      actorUserId: gate.userId,
      transactionId,
      reason,
      audit: await getAuditRequestMetadata(formData),
    });
    revalidatePath("/assets/inventory", "layout");
    return { status: "success", message: `Reversed by ${result.number}.`, redirectTo: `/assets/inventory/movements/${result.transactionId}` };
  } catch (error) {
    return fail(error, "The movement could not be reversed. Try again.");
  }
}
