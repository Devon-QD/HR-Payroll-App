import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { createStoredFileRecord } from "@/src/modules/hr/lib/create-stored-file-record";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { FormError, text } from "@/src/modules/inventory/lib/form-state";
import {
  CORRECTION_KINDS,
  kindPutsTo,
  kindTakesFrom,
  isRecipientType,
  KIND_TYPE,
  movementDate,
  parseMovementLines,
  type MovementKind,
  type MovementLine,
  type RecipientType,
} from "@/src/modules/inventory/lib/movements";
import { storeInventoryMovementFile } from "@/src/modules/inventory/lib/store-item-file";
import { isWithin, type Within } from "@/src/modules/inventory/lib/stock-registers";
import { averageCosts } from "@/src/modules/inventory/services/costing";
import { InventoryRefusal, postStockInTx, type PostStockResult, type StockLineInput, type StockRecipient } from "@/src/modules/inventory/services/stock-engine";

const DOCUMENT_KINDS = new Set(["DELIVERY_NOTE", "INVOICE", "PURCHASE_ORDER", "OTHER"]);

export type MovementActor = { userId: string; organizationId: string; within: Within };

/**
 * Read and check a stock form, then hand back what writes it. The caller
 * owns the database transaction, so the counter can save equipment and
 * supplies together. Who may do it is checked by the caller.
 */
export async function prepareMovement(formData: FormData, kind: MovementKind, actor: MovementActor): Promise<(tx: Prisma.TransactionClient) => Promise<PostStockResult>> {
  const parsed = parseMovementLines(formData.get("lines"), kind);
  if (!parsed.ok) throw new FormError(parsed.message, "lines");
  const when = movementDate(text(formData, "occurredOn", 10));
  if (!when.ok) throw new FormError(when.message, "occurredOn");
  const direction = formData.get("direction") === "add" ? "add" : "remove";
  const takes = kindTakesFrom(kind, direction);
  const puts = kindPutsTo(kind, direction);
  const fromLocationId = takes ? text(formData, "fromLocationId", 40) : null;
  const toLocationId = puts ? text(formData, "toLocationId", 40) : null;
  if (takes && !fromLocationId) throw new FormError("Choose where the stock comes from.", "fromLocationId");
  if (puts && !toLocationId) throw new FormError("Choose where the stock goes.", "toLocationId");
  if (kind === "transfer" && fromLocationId === toLocationId) throw new FormError("Choose two different places.", "toLocationId");

  const recipient = kind === "issue" || kind === "return" ? await readRecipient(formData, actor.organizationId, kind) : null;
  const supplierId = kind === "receive" ? text(formData, "supplierId", 40) : null;
  if (supplierId && !(await prisma.inventorySupplier.findFirst({ where: { id: supplierId, organizationId: actor.organizationId }, select: { id: true } }))) {
    throw new FormError("Choose a supplier from the list.", "supplierId");
  }
  const reference = text(formData, "reference", 80);
  const reason = text(formData, "reason", 300);
  const notes = text(formData, "notes", 1000);
  if (kind === "return" && !reason) throw new FormError("Say why it came back.", "reason");
  if (CORRECTION_KINDS.includes(kind) && !reason) throw new FormError("Give the reason.", "reason");

  const items = await prisma.inventoryItem.findMany({
    where: { organizationId: actor.organizationId, id: { in: parsed.lines.map((l) => l.itemId) } },
    select: { id: true, name: true, categoryId: true, baseUnitId: true, tracksBatches: true, tracksExpiry: true, units: { select: { unitId: true, factor: true } } },
  });
  const { within } = actor;
  if (items.some((i) => !isWithin(within, i.categoryId))) throw new FormError("Your register does not look after one of these items. Nothing was recorded.", "lines");
  const byId = new Map(items.map((i) => [i.id, i]));

  const file = formData.get("file");
  const upload = kind === "receive" && file instanceof File && file.size > 0 ? file : null;
  const documentKind = String(formData.get("documentKind") ?? "DELIVERY_NOTE");
  const stored = upload
    ? await storeInventoryMovementFile({ organizationId: actor.organizationId, file: upload }).catch((error: unknown) => {
        throw new FormError(error instanceof Error ? error.message : "The file could not be stored.", "file");
      })
    : null;

  const factorOf = (line: MovementLine) => {
    const item = byId.get(line.itemId);
    if (!item) throw new InventoryRefusal("An item was not found. Reload the page.");
    if (line.unitId === item.baseUnitId) return 1;
    const pack = item.units.find((u) => u.unitId === line.unitId);
    if (!pack) throw new InventoryRefusal(`${item.name} isn't counted in that unit.`);
    return Number(pack.factor);
  };
  const averages = kind === "receive" ? new Map<string, number>() : await averageCosts(actor.organizationId, items.map((i) => i.id));
  const audit = await getAuditRequestMetadata(formData);
  const formKey = text(formData, "formKey", 80);

  return async (tx) => {
    const lines: StockLineInput[] = [];
    for (const line of parsed.lines) {
      const item = byId.get(line.itemId)!;
      const factor = factorOf(line);
      let batchId = line.batchId;
      if (kind === "receive") {
        if (item.tracksBatches && !line.batchNumber) throw new FormError(`${item.name} is tracked by batch: give the batch or lot number.`, "lines");
        if (item.tracksExpiry && line.batchNumber && !line.expiresOn) throw new FormError(`${item.name} has expiry dates: give the expiry date.`, "lines");
        batchId = line.batchNumber ? await findOrCreateBatch(tx, item.id, line.batchNumber, line.expiresOn) : null;
      }
      const baseCost = kind === "receive" ? (line.unitCost === null ? null : line.unitCost / factor) : (averages.get(item.id) ?? null);
      lines.push({
        itemId: item.id,
        batchId,
        fromLocationId,
        toLocationId,
        enteredQuantity: line.quantity,
        enteredUnitId: line.unitId,
        unitCost: baseCost === null ? null : baseCost.toFixed(4),
        reason: line.reason,
      });
    }
    const posted = await postStockInTx(tx, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      type: KIND_TYPE[kind],
      lines,
      occurredAt: when.date,
      idempotencyKey: formKey ? `${kind}:${formKey}` : null,
      recipient,
      supplierId,
      reason,
      reference,
      notes,
      audit,
    });
    if (posted.replayed) return posted;
    if (stored) {
      const storedFileId = await createStoredFileRecord({ organizationId: actor.organizationId, meta: stored, uploadedByUserId: actor.userId }, tx);
      await tx.inventoryTransactionDocument.create({
        data: { transactionId: posted.transactionId, storedFileId, kind: DOCUMENT_KINDS.has(documentKind) ? documentKind : "OTHER", createdByUserId: actor.userId },
      });
    }
    if (kind === "receive" && supplierId) {
      for (const line of parsed.lines) {
        const price = line.unitCost === null ? null : line.unitCost / factorOf(line);
        const link = await tx.inventoryItemSupplier.findFirst({ where: { itemId: line.itemId, supplierId }, select: { id: true } });
        const data = { lastPurchasedOn: when.date, ...(price === null ? {} : { lastPrice: price.toFixed(4) }) };
        if (link) await tx.inventoryItemSupplier.update({ where: { id: link.id }, data });
        else await tx.inventoryItemSupplier.create({ data: { itemId: line.itemId, supplierId, ...data } });
      }
    }
    return posted;
  };
}

async function readRecipient(formData: FormData, organizationId: string, kind: MovementKind): Promise<StockRecipient | null> {
  const given = formData.get("recipientType");
  // Take back with only a department chosen: it came back from that department.
  const type = !given && kind === "return" && text(formData, "departmentId", 40) ? "DEPARTMENT" : given;
  if (!type || type === "") {
    if (kind === "issue") throw new FormError("Choose who or what it is for.", "recipientType");
    return null;
  }
  if (!isRecipientType(type)) throw new FormError("Choose who or what it is for.", "recipientType");
  const id = text(formData, "recipientId", 40);
  const label = text(formData, "recipientText", 200);
  const missing = () => new FormError("Choose one from the list.", "recipientId");
  if (kind === "issue" || kind === "return") {
    // Issue and take back: the department is its own field, recorded with whatever the stock is for
    // (a cyan toner to the Kyocera copier, in Legal).
    const departmentId = text(formData, "departmentId", 40);
    if (departmentId && !(await prisma.department.findFirst({ where: { id: departmentId, organizationId }, select: { id: true } }))) {
      throw new FormError("Choose a department from the list.", "departmentId");
    }
    if (type === "DEPARTMENT") {
      if (!departmentId) throw new FormError("Choose the department.", "departmentId");
      return { type, departmentId };
    }
    const target = await readTarget(type, id, label, organizationId, missing);
    // Issue to a machine may also name the person it is for (the one who asked).
    const forEmployeeId = kind === "issue" && type === "ASSET" ? text(formData, "forEmployeeId", 40) : null;
    if (forEmployeeId && !(await prisma.employee.findFirst({ where: { id: forEmployeeId, organizationId, deletedAt: null, ...staffOnlyEmployeeWhere() }, select: { id: true } }))) {
      throw new FormError("Choose a person from the list.", "forEmployeeId");
    }
    return { ...target, ...(forEmployeeId ? { employeeId: forEmployeeId } : {}), departmentId: departmentId || null };
  }
  return readTarget(type, id, label, organizationId, missing);
}

async function readTarget(
  type: RecipientType,
  id: string | null,
  label: string | null,
  organizationId: string,
  missing: () => FormError,
): Promise<StockRecipient> {
  switch (type) {
    case "EMPLOYEE":
      if (!id || !(await prisma.employee.findFirst({ where: { id, organizationId, deletedAt: null, ...staffOnlyEmployeeWhere() }, select: { id: true } }))) throw missing();
      return { type, employeeId: id };
    case "DEPARTMENT":
      if (!id || !(await prisma.department.findFirst({ where: { id, organizationId }, select: { id: true } }))) throw missing();
      return { type, departmentId: id };
    case "ASSET":
      if (!id || !(await prisma.asset.findFirst({ where: { id, organizationId }, select: { id: true } }))) throw missing();
      return { type, assetId: id };
    case "LOCATION":
      if (!id || !(await prisma.location.findFirst({ where: { id, organizationId }, select: { id: true } }))) throw missing();
      return { type, locationId: id };
    default:
      if (!label) throw new FormError("Say who or what it is for.", "recipientText");
      return { type, text: label };
  }
}

async function findOrCreateBatch(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  itemId: string,
  batchNumber: string,
  expiresOn: string | null,
): Promise<string> {
  const existing = await tx.inventoryBatch.findFirst({ where: { itemId, batchNumber }, select: { id: true, expiresOn: true } });
  const expiry = expiresOn ? new Date(`${expiresOn}T00:00:00Z`) : null;
  if (existing) {
    if (expiry && existing.expiresOn && existing.expiresOn.getTime() !== expiry.getTime()) {
      throw new FormError(`Batch ${batchNumber} is already recorded with a different expiry date.`, "lines");
    }
    if (expiry && !existing.expiresOn) await tx.inventoryBatch.update({ where: { id: existing.id }, data: { expiresOn: expiry } });
    return existing.id;
  }
  const created = await tx.inventoryBatch.create({ data: { itemId, batchNumber, expiresOn: expiry }, select: { id: true } });
  return created.id;
}
