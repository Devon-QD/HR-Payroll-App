"use server";

import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { createStoredFileRecord } from "@/src/modules/hr/lib/create-stored-file-record";
import { requireInventoryActor, type InventoryPermission } from "@/src/modules/inventory/data/inventory-access";
import { checked, fail, FormError, quantity, required, text, wholeNumber, type InventoryFormState } from "@/src/modules/inventory/lib/form-state";
import { modelLabel, ruleFitsAsset, normalizeModel } from "@/src/modules/inventory/lib/fits";
import { levelsError } from "@/src/modules/inventory/lib/levels";
import { toMilli } from "@/src/modules/inventory/lib/quantity";
import { parseFieldValue } from "@/src/modules/inventory/lib/starters";
import { storeInventoryItemFile } from "@/src/modules/inventory/lib/store-item-file";
import { stockItemBlockers } from "@/src/modules/admin/lib/record-removal-blockers";
import { mergeItems } from "@/src/modules/inventory/services/merge-items";
import { postStockInTx } from "@/src/modules/inventory/services/stock-engine";

type Actor = { userId: string; organizationId: string };

async function gate(permission: InventoryPermission): Promise<Actor | InventoryFormState> {
  const actor = await requireInventoryActor(permission);
  if (!actor.ok) return { status: "error", message: actor.message };
  return { userId: actor.userId, organizationId: actor.organizationId };
}
const refused = (a: Actor | InventoryFormState): a is InventoryFormState => "status" in a;

async function auditItem(
  db: Prisma.TransactionClient | typeof prisma,
  formData: FormData,
  actor: Actor,
  itemId: string,
  action: string,
  description: string,
  newValues?: Record<string, unknown>,
  oldValues?: Record<string, unknown>,
) {
  await recordAuditEvent(db, {
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: "assets",
    action,
    entityType: "InventoryItem",
    entityId: itemId,
    description,
    newValues: newValues as Prisma.InputJsonValue | undefined,
    oldValues: oldValues as Prisma.InputJsonValue | undefined,
    ...(await getAuditRequestMetadata(formData)),
  });
}

function refresh(itemId?: string) {
  revalidatePath("/assets/inventory", "layout");
  if (itemId) revalidatePath(`/assets/inventory/items/${itemId}`);
}

async function nextSku(tx: Prisma.TransactionClient, organizationId: string): Promise<string> {
  for (;;) {
    const [row] = await tx.$queryRaw<{ lastValue: number }[]>`
      INSERT INTO "inventory"."sequences" ("organizationId", "kind", "year", "lastValue")
      VALUES (${organizationId}, 'SKU', 0, 1)
      ON CONFLICT ("organizationId", "kind", "year") DO UPDATE SET "lastValue" = "inventory"."sequences"."lastValue" + 1
      RETURNING "lastValue"`;
    const sku = `ITM-${String(row.lastValue).padStart(5, "0")}`;
    // Someone may have typed this code by hand; skip it.
    if (!(await tx.inventoryItem.count({ where: { organizationId, sku } }))) return sku;
  }
}

/** Custom field values from attr_<key> inputs, checked against their definitions. */
async function readAttributes(formData: FormData, organizationId: string, categoryId: string, previous: Record<string, unknown> = {}) {
  const [fields, categories] = await Promise.all([
    prisma.inventoryFieldDefinition.findMany({ where: { organizationId, isActive: true } }),
    prisma.inventoryCategory.findMany({ where: { organizationId }, select: { id: true, parentId: true } }),
  ]);
  const chain = new Set<string>();
  let cursor: string | null = categoryId;
  for (let i = 0; cursor && i < 8; i++) {
    chain.add(cursor);
    cursor = categories.find((c) => c.id === cursor)?.parentId ?? null;
  }
  const out: Record<string, unknown> = { ...previous };
  for (const field of fields) {
    if (field.categoryId && !chain.has(field.categoryId)) continue;
    const raw = formData.get(`attr_${field.key}`);
    const parsed = parseFieldValue(
      { label: field.label, fieldType: field.fieldType, required: field.required, options: Array.isArray(field.options) ? (field.options as string[]) : [] },
      typeof raw === "string" ? raw : null,
    );
    if (!parsed.ok) throw new FormError(parsed.message, `attr_${field.key}`);
    if (parsed.value === null) delete out[field.key];
    else out[field.key] = parsed.value;
  }
  return out;
}

async function readCommon(formData: FormData, actor: Actor) {
  const categoryId = required(formData, "categoryId", "a category");
  const category = await prisma.inventoryCategory.findFirst({ where: { id: categoryId, organizationId: actor.organizationId }, select: { id: true } });
  if (!category) throw new FormError("Choose a category from the list.", "categoryId");
  const responsibleDepartmentId = text(formData, "responsibleDepartmentId");
  if (responsibleDepartmentId && !(await prisma.department.count({ where: { id: responsibleDepartmentId, organizationId: actor.organizationId } }))) {
    throw new FormError("Choose a department from the list.", "responsibleDepartmentId");
  }
  const barcode = text(formData, "barcode", 80);
  const sku = text(formData, "sku", 40)?.toUpperCase() ?? null;
  if (sku && !/^[A-Z0-9][A-Z0-9._/-]*$/.test(sku)) throw new FormError("Use letters, numbers, dots, dashes or slashes.", "sku");
  return {
    name: required(formData, "name", "the item's name", 160),
    categoryId,
    sku,
    brand: text(formData, "brand", 80),
    model: text(formData, "model", 80),
    description: text(formData, "description", 2000),
    barcode,
    responsibleDepartmentId,
    tracksBatches: checked(formData, "tracksBatches"),
    tracksExpiry: checked(formData, "tracksExpiry"),
    notes: text(formData, "notes", 2000),
  };
}

// ─── Create and edit ────────────────────────────────────────────────────────

/** Register an item, with optional levels, pack size, supplier and opening stock, all at once. */
export async function createItem(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const common = await readCommon(formData, actor);
    const baseUnitId = required(formData, "baseUnitId", "the unit it is counted in");
    const baseUnit = await prisma.inventoryUnit.findFirst({ where: { id: baseUnitId, organizationId: actor.organizationId, isActive: true } });
    if (!baseUnit) throw new FormError("Choose a unit from the list.", "baseUnitId");
    const attributes = await readAttributes(formData, actor.organizationId, common.categoryId);

    const levels = {
      earlyWarnAt: quantity(formData, "earlyWarnAt"),
      reorderAt: quantity(formData, "reorderAt"),
      criticalAt: quantity(formData, "criticalAt"),
      minLevel: null,
      maxLevel: quantity(formData, "maxLevel"),
      reorderQuantity: quantity(formData, "reorderQuantity"),
    };
    const levelsProblem = levelsError(levels);
    if (levelsProblem) throw new FormError(levelsProblem, "reorderAt");
    const hasLevels = Object.values(levels).some((v) => v !== null);
    const canSetLevels = (await requireInventoryActor("inventory.thresholds.manage")).ok;
    if (hasLevels && !canSetLevels) throw new FormError("You may not set stock levels. Leave them blank.");

    const packUnitId = text(formData, "packUnitId");
    const packFactor = quantity(formData, "packFactor", { allowZero: false });
    if (packUnitId && packUnitId === baseUnitId) throw new FormError("A pack size needs a different unit from the one the item is counted in.", "packUnitId");
    if (packUnitId && !packFactor) throw new FormError("Say how many it holds.", "packFactor");
    if (packUnitId && !(await prisma.inventoryUnit.count({ where: { id: packUnitId, organizationId: actor.organizationId } }))) throw new FormError("Choose a unit from the list.", "packUnitId");

    const supplierId = text(formData, "supplierId");
    if (supplierId && !(await prisma.inventorySupplier.count({ where: { id: supplierId, organizationId: actor.organizationId } }))) throw new FormError("Choose a supplier from the list.", "supplierId");
    const supplierCode = text(formData, "supplierCode", 60);

    const openingQty = quantity(formData, "openingQuantity");
    const openingLocationId = text(formData, "openingLocationId");
    const openingCost = text(formData, "openingUnitCost", 20);
    if (openingQty && !openingLocationId) throw new FormError("Choose where the stock is.", "openingLocationId");
    if (openingQty && !baseUnit.allowsFraction && !Number.isInteger(openingQty)) throw new FormError(`${baseUnit.name} is counted in whole units.`, "openingQuantity");
    if (openingQty && !(await requireInventoryActor("inventory.receive")).ok) throw new FormError("You may not add stock. Leave the opening quantity blank.");
    const idempotencyKey = text(formData, "formKey", 80);

    const duplicate = await prisma.inventoryItem.findFirst({
      where: { organizationId: actor.organizationId, categoryId: common.categoryId, name: { equals: common.name, mode: "insensitive" }, status: "ACTIVE" },
      select: { id: true, sku: true },
    });
    if (duplicate) {
      // The same form sent twice lands here: send them to the item it made.
      if (idempotencyKey && (await prisma.auditEvent.count({ where: { organizationId: actor.organizationId, entityId: duplicate.id, action: "INVENTORY_ITEM_CREATED", userId: actor.userId, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } } }))) {
        return { status: "success", message: "Item added.", redirectTo: `/assets/inventory/items/${duplicate.id}` };
      }
      throw new FormError(`${common.name} is already in this category (${duplicate.sku}).`, "name");
    }

    const item = await prisma.$transaction(
      async (tx) => {
        const sku = common.sku ?? (await nextSku(tx, actor.organizationId));
        const created = await tx.inventoryItem.create({
          data: { organizationId: actor.organizationId, ...common, sku, baseUnitId, attributes: attributes as Prisma.InputJsonValue, createdByUserId: actor.userId },
          select: { id: true, sku: true, name: true },
        });
        if (packUnitId && packFactor) {
          await tx.inventoryItemUnit.create({ data: { itemId: created.id, unitId: packUnitId, factor: String(packFactor), isDefault: true } });
        }
        if (supplierId) {
          await tx.inventoryItemSupplier.create({ data: { itemId: created.id, supplierId, supplierCode, isPreferred: true } });
        }
        if (hasLevels) {
          await tx.inventoryReorderPolicy.create({
            data: {
              organizationId: actor.organizationId,
              itemId: created.id,
              ...Object.fromEntries(Object.entries(levels).map(([k, v]) => [k, v === null ? null : String(v)])),
              updatedByUserId: actor.userId,
            },
          });
        }
        await auditItem(tx, formData, actor, created.id, "INVENTORY_ITEM_CREATED", `Registered ${created.name} (${created.sku}).`, { ...common, sku, baseUnit: baseUnit.name, levels: hasLevels ? levels : null });
        if (openingQty) {
          await postStockInTx(tx, {
            organizationId: actor.organizationId,
            actorUserId: actor.userId,
            type: "OPENING",
            idempotencyKey: idempotencyKey ? `opening:${idempotencyKey}` : null,
            reason: "Opening stock when the item was registered",
            lines: [
              {
                itemId: created.id,
                toLocationId: openingLocationId,
                enteredQuantity: toMilli(openingQty) ?? 0,
                enteredUnitId: baseUnitId,
                unitCost: openingCost,
              },
            ],
          });
        }
        return created;
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
    refresh(item.id);
    return { status: "success", message: `Added ${item.name} (${item.sku}).`, redirectTo: `/assets/inventory/items/${item.id}` };
  } catch (error) {
    return fail(error, "The item could not be added.");
  }
}

export async function updateItem(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = required(formData, "id", "an item");
    const before = await prisma.inventoryItem.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!before) return { status: "error", message: "We couldn't find this item. It may have been deleted — refresh the page." };
    const common = await readCommon(formData, actor);
    const used = await prisma.inventoryTransactionLine.count({ where: { itemId: id } });
    const baseUnitId = text(formData, "baseUnitId") ?? before.baseUnitId;
    if (baseUnitId !== before.baseUnitId) {
      if (used) throw new FormError("Stock has been recorded in this unit, so it can't change. Register a new item instead.", "baseUnitId");
      if (!(await prisma.inventoryUnit.count({ where: { id: baseUnitId, organizationId: actor.organizationId } }))) throw new FormError("Choose a unit from the list.", "baseUnitId");
    }
    if (used && common.tracksBatches !== before.tracksBatches) {
      throw new FormError("Batch tracking can't be switched once stock has been recorded.", "tracksBatches");
    }
    const attributes = await readAttributes(formData, actor.organizationId, common.categoryId, (before.attributes ?? {}) as Record<string, unknown>);
    const data = { ...common, sku: common.sku ?? before.sku, baseUnitId, attributes: attributes as Prisma.InputJsonValue };
    await prisma.$transaction(async (tx) => {
      await tx.inventoryItem.update({ where: { id }, data });
      const changed = Object.fromEntries(
        Object.entries(data).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((before as Record<string, unknown>)[k])),
      );
      const was = Object.fromEntries(Object.keys(changed).map((k) => [k, (before as Record<string, unknown>)[k]]));
      await auditItem(tx, formData, actor, id, "INVENTORY_ITEM_UPDATED", `Updated ${common.name}.`, changed, was);
    });
    refresh(id);
    return { status: "success", message: "Item saved.", redirectTo: `/assets/inventory/items/${id}` };
  } catch (error) {
    return fail(error, "The item could not be saved.");
  }
}

// ─── Archive, restore, delete ───────────────────────────────────────────────

export async function setItemArchived(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = required(formData, "id", "an item");
    const archive = checked(formData, "archive");
    const item = await prisma.inventoryItem.findFirst({ where: { id, organizationId: actor.organizationId }, select: { name: true, status: true, mergedIntoId: true } });
    if (!item) return { status: "error", message: "We couldn't find this item. It may have been deleted — refresh the page." };
    if (!archive && item.mergedIntoId) return { status: "error", message: "This item was merged into another and stays archived." };
    if (archive) {
      const reserved = await prisma.inventoryBalance.count({ where: { itemId: id, reserved: { gt: 0 } } });
      if (reserved) return { status: "error", message: "Some of this item is reserved for a request. Release or issue it first." };
    }
    await prisma.$transaction(async (tx) => {
      await tx.inventoryItem.update({ where: { id }, data: archive ? { status: "ARCHIVED", archivedAt: new Date() } : { status: "ACTIVE", archivedAt: null } });
      await auditItem(tx, formData, actor, id, archive ? "INVENTORY_ITEM_ARCHIVED" : "INVENTORY_ITEM_REACTIVATED", `${archive ? "Archived" : "Restored"} ${item.name}.`);
    });
    refresh(id);
    return { status: "success", message: archive ? `${item.name} archived. Its history stays, and any stock left can still be moved out or written off.` : `${item.name} is back in use.` };
  } catch (error) {
    return fail(error, "The item could not be changed.");
  }
}

/** Only an item that never had stock movements can be deleted; anything else is archived. */
export async function deleteItem(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.delete");
  if (refused(actor)) return actor;
  const deletion = await assertRecordDeletionAllowed(actor.organizationId);
  if (!deletion.ok) return { status: "error", message: deletion.message };
  try {
    const id = required(formData, "id", "an item");
    const item = await prisma.inventoryItem.findFirst({
      where: { id, organizationId: actor.organizationId },
      select: {
        name: true,
        sku: true,
        _count: { select: { lines: true, mergedFrom: true, requestLines: true, stocktakeLines: true, balances: true } },
        documents: { select: { storedFileId: true } },
        photoFileId: true,
      },
    });
    if (!item) return { status: "error", message: "We couldn't find this item. It may have been deleted — refresh the page." };
    // Requests, counts and stock records keep the item, so each one stops the delete.
    const blockers = stockItemBlockers({
      movementLines: item._count.lines,
      mergedFrom: item._count.mergedFrom,
      requestLines: item._count.requestLines,
      stocktakeLines: item._count.stocktakeLines,
      balances: item._count.balances,
    });
    if (blockers.length) return { status: "error", message: `${item.name} can't be deleted. ${blockers.join(" ")}` };
    const fileIds = [...item.documents.map((d) => d.storedFileId), ...(item.photoFileId ? [item.photoFileId] : [])];
    await prisma.$transaction(async (tx) => {
      await tx.inventoryItem.delete({ where: { id } });
      if (fileIds.length) await tx.storedFile.updateMany({ where: { id: { in: fileIds } }, data: { archivedAt: new Date() } });
      await auditItem(tx, formData, actor, id, "INVENTORY_ITEM_DELETED", `Deleted ${item.name} (${item.sku}).`);
    });
    refresh();
    return { status: "success", message: `Deleted ${item.name}.`, redirectTo: "/assets/inventory" };
  } catch (error) {
    return fail(error, "The item could not be deleted.");
  }
}

/** Merge a duplicate into the item to keep (stock, suppliers); the duplicate is archived. */
export async function mergeItem(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  const adjust = await requireInventoryActor("inventory.adjust");
  if (!adjust.ok) return { status: "error", message: "Merging moves stock, so it needs permission to correct stock too." };
  try {
    const duplicateId = required(formData, "id", "an item");
    const targetId = required(formData, "targetId", "the item to keep");
    const result = await mergeItems({ organizationId: actor.organizationId, actorUserId: actor.userId, duplicateId, targetId, audit: await getAuditRequestMetadata(formData) });
    refresh(duplicateId);
    refresh(targetId);
    return {
      status: "success",
      message: `Merged into ${result.targetName}${result.movementNumber ? `; stock moved by ${result.movementNumber}` : ""}.`,
      redirectTo: `/assets/inventory/items/${targetId}`,
    };
  } catch (error) {
    return fail(error, "The items could not be merged.");
  }
}

// ─── Pack sizes ─────────────────────────────────────────────────────────────

export async function savePackUnit(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const itemId = required(formData, "itemId", "an item");
    const unitId = required(formData, "unitId", "a unit");
    const factor = quantity(formData, "factor", { allowZero: false });
    if (!factor) throw new FormError("Say how many it holds.", "factor");
    const item = await prisma.inventoryItem.findFirst({ where: { id: itemId, organizationId: actor.organizationId }, select: { name: true, baseUnitId: true, baseUnit: { select: { allowsFraction: true } } } });
    if (!item) return { status: "error", message: "We couldn't find this item. It may have been deleted — refresh the page." };
    if (unitId === item.baseUnitId) throw new FormError("Choose a unit other than the one the item is counted in.", "unitId");
    if (!item.baseUnit.allowsFraction && !Number.isInteger(factor)) throw new FormError("This item is counted in whole units, so a pack holds a whole number.", "factor");
    const unit = await prisma.inventoryUnit.findFirst({ where: { id: unitId, organizationId: actor.organizationId }, select: { name: true } });
    if (!unit) throw new FormError("Choose a unit from the list.", "unitId");
    const existing = await prisma.inventoryItemUnit.findFirst({ where: { itemId, unitId } });
    if (existing && Number(existing.factor) !== factor) {
      const used = await prisma.inventoryTransactionLine.count({ where: { itemId, enteredUnitId: unitId } });
      if (used) throw new FormError(`Stock was recorded in ${unit.name.toLowerCase()}s of ${Number(existing.factor)}, so the size can't change. Add a new unit for the new size.`, "factor");
    }
    const barcode = text(formData, "barcode", 80);
    await prisma.$transaction(async (tx) => {
      if (existing) await tx.inventoryItemUnit.update({ where: { id: existing.id }, data: { factor: String(factor), barcode } });
      else await tx.inventoryItemUnit.create({ data: { itemId, unitId, factor: String(factor), barcode } });
      await auditItem(tx, formData, actor, itemId, "INVENTORY_PACK_SAVED", `${unit.name} of ${factor} for ${item.name}.`, { unit: unit.name, factor, barcode });
    });
    refresh(itemId);
    return { status: "success", message: "Pack size saved." };
  } catch (error) {
    return fail(error, "The pack size could not be saved.");
  }
}

export async function removePackUnit(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = required(formData, "id", "a pack size");
    const pack = await prisma.inventoryItemUnit.findFirst({ where: { id, item: { organizationId: actor.organizationId } }, include: { unit: { select: { name: true } } } });
    if (!pack) return { status: "error", message: "We couldn't find this pack size. It may have been deleted — refresh the page." };
    await prisma.$transaction(async (tx) => {
      await tx.inventoryItemUnit.delete({ where: { id } });
      await auditItem(tx, formData, actor, pack.itemId, "INVENTORY_PACK_REMOVED", `Removed the ${pack.unit.name.toLowerCase()} pack size.`);
    });
    refresh(pack.itemId);
    return { status: "success", message: "Pack size removed. Movements already recorded in it keep their quantities." };
  } catch (error) {
    return fail(error, "The pack size could not be removed.");
  }
}

// ─── Suppliers on an item ───────────────────────────────────────────────────

export async function saveItemSupplier(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const itemId = required(formData, "itemId", "an item");
    const supplierId = required(formData, "supplierId", "a supplier");
    const [item, supplier] = await Promise.all([
      prisma.inventoryItem.findFirst({ where: { id: itemId, organizationId: actor.organizationId }, select: { name: true } }),
      prisma.inventorySupplier.findFirst({ where: { id: supplierId, organizationId: actor.organizationId }, select: { name: true } }),
    ]);
    if (!item) return { status: "error", message: "We couldn't find this item. It may have been deleted — refresh the page." };
    if (!supplier) throw new FormError("Choose a supplier from the list.", "supplierId");
    const lastPrice = quantity(formData, "lastPrice");
    const data = {
      supplierCode: text(formData, "supplierCode", 60),
      lastPrice: lastPrice === null ? null : String(lastPrice),
      leadTimeDays: wholeNumber(formData, "leadTimeDays", 365),
      isPreferred: checked(formData, "isPreferred"),
    };
    await prisma.$transaction(async (tx) => {
      if (data.isPreferred) await tx.inventoryItemSupplier.updateMany({ where: { itemId }, data: { isPreferred: false } });
      await tx.inventoryItemSupplier.upsert({ where: { itemId_supplierId: { itemId, supplierId } }, create: { itemId, supplierId, ...data }, update: data });
      await auditItem(tx, formData, actor, itemId, "INVENTORY_ITEM_SUPPLIER_SAVED", `${supplier.name} supplies ${item.name}.`, { supplier: supplier.name, ...data });
    });
    refresh(itemId);
    return { status: "success", message: "Supplier saved." };
  } catch (error) {
    return fail(error, "The supplier could not be saved.");
  }
}

export async function removeItemSupplier(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = required(formData, "id", "a supplier link");
    const link = await prisma.inventoryItemSupplier.findFirst({ where: { id, item: { organizationId: actor.organizationId } }, include: { supplier: { select: { name: true } } } });
    if (!link) return { status: "error", message: "We couldn't find this supplier link. It may have been deleted — refresh the page." };
    await prisma.$transaction(async (tx) => {
      await tx.inventoryItemSupplier.delete({ where: { id } });
      await auditItem(tx, formData, actor, link.itemId, "INVENTORY_ITEM_SUPPLIER_REMOVED", `${link.supplier.name} no longer listed as a supplier.`);
    });
    refresh(link.itemId);
    return { status: "success", message: "Supplier removed from this item." };
  } catch (error) {
    return fail(error, "The supplier could not be removed.");
  }
}

// ─── Machines an item fits ──────────────────────────────────────────────────

export async function addItemFit(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const itemId = required(formData, "itemId", "an item");
    const item = await prisma.inventoryItem.findFirst({ where: { id: itemId, organizationId: actor.organizationId }, select: { name: true } });
    if (!item) return { status: "error", message: "We couldn't find this item. It may have been deleted — refresh the page." };
    const kind = String(formData.get("kind") ?? "asset");
    const existing = await prisma.inventoryCompatibility.findMany({ where: { itemId }, select: { assetId: true, manufacturer: true, modelName: true } });

    let data: { assetId: string | null; manufacturer: string | null; modelName: string | null };
    let label: string;
    if (kind === "model") {
      const modelName = text(formData, "modelName", 120);
      if (!modelName) throw new FormError("Enter or choose a model.", "modelName");
      const manufacturer = text(formData, "manufacturer", 120);
      data = { assetId: null, manufacturer, modelName };
      label = `every ${modelLabel(manufacturer, modelName)}`;
      if (existing.some((r) => !r.assetId && normalizeModel(r.modelName) === normalizeModel(modelName) && normalizeModel(r.manufacturer) === normalizeModel(manufacturer))) {
        throw new FormError("That model is already listed.", "modelName");
      }
    } else {
      const assetId = required(formData, "assetId", "an asset");
      const asset = await prisma.asset.findFirst({ where: { id: assetId, organizationId: actor.organizationId, archivedAt: null }, select: { assetNumber: true } });
      if (!asset) throw new FormError("Choose an asset from the list.", "assetId");
      if (existing.some((r) => r.assetId === assetId)) throw new FormError("That asset is already listed.", "assetId");
      data = { assetId, manufacturer: null, modelName: null };
      label = asset.assetNumber;
    }
    await prisma.$transaction(async (tx) => {
      await tx.inventoryCompatibility.create({ data: { organizationId: actor.organizationId, itemId, ...data } });
      await auditItem(tx, formData, actor, itemId, "INVENTORY_ITEM_FIT_ADDED", `${item.name} fits ${label}.`, data);
    });
    refresh(itemId);
    if (data.assetId) revalidatePath(`/assets/${data.assetId}`);
    return { status: "success", message: "Added." };
  } catch (error) {
    return fail(error, "That could not be added.");
  }
}

export async function removeItemFit(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = required(formData, "id", "a machine");
    const rule = await prisma.inventoryCompatibility.findFirst({ where: { id, organizationId: actor.organizationId }, include: { asset: { select: { assetNumber: true } } } });
    if (!rule) return { status: "error", message: "That was already removed." };
    const label = rule.asset ? rule.asset.assetNumber : `every ${modelLabel(rule.manufacturer, rule.modelName)}`;
    await prisma.$transaction(async (tx) => {
      await tx.inventoryCompatibility.delete({ where: { id } });
      await auditItem(tx, formData, actor, rule.itemId, "INVENTORY_ITEM_FIT_REMOVED", `No longer listed as fitting ${label}.`);
    });
    refresh(rule.itemId);
    if (rule.assetId) revalidatePath(`/assets/${rule.assetId}`);
    return { status: "success", message: "Removed." };
  } catch (error) {
    return fail(error, "That could not be removed.");
  }
}

/**
 * A stock item set to fit one machine, widened to every machine of that model
 * (asked when a second one of the model is on the register). If the model is
 * already listed for the item, the one-machine line is simply dropped.
 */
export async function widenItemFit(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = required(formData, "id", "a fit");
    const rule = await prisma.inventoryCompatibility.findFirst({
      where: { id, organizationId: actor.organizationId, assetId: { not: null } },
      include: { asset: { select: { assetNumber: true, manufacturer: true, modelName: true } }, item: { select: { name: true } } },
    });
    if (!rule?.asset) return { status: "error", message: "That has already changed. Refresh the page." };
    const modelName = rule.asset.modelName?.trim();
    if (!modelName) return { status: "error", message: `${rule.asset.assetNumber} has no model recorded.` };
    const manufacturer = rule.asset.manufacturer?.trim() || null;
    const label = modelLabel(manufacturer, modelName);
    const others = await prisma.inventoryCompatibility.findMany({ where: { itemId: rule.itemId, assetId: null }, select: { manufacturer: true, modelName: true } });
    const listed = others.some((r) => ruleFitsAsset({ assetId: null, manufacturer: r.manufacturer, modelName: r.modelName }, { id: "", manufacturer, modelName }));
    await prisma.$transaction(async (tx) => {
      if (listed) await tx.inventoryCompatibility.delete({ where: { id } });
      else await tx.inventoryCompatibility.update({ where: { id }, data: { assetId: null, manufacturer, modelName } });
      await auditItem(tx, formData, actor, rule.itemId, "INVENTORY_ITEM_FIT_WIDENED", `${rule.item.name} now fits every ${label}, not only ${rule.asset!.assetNumber}.`, { manufacturer, modelName }, { assetId: rule.assetId });
    });
    refresh(rule.itemId);
    revalidatePath("/assets", "layout");
    return { status: "success", message: `${rule.item.name} now fits every ${label}.` };
  } catch (error) {
    return fail(error, "That could not be changed.");
  }
}

// ─── Photo and documents ────────────────────────────────────────────────────

const DOCUMENT_KINDS = ["DATASHEET", "SAFETY", "OTHER"] as const;

export async function uploadItemFile(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const itemId = required(formData, "itemId", "an item");
    const asPhoto = text(formData, "kind") === "PHOTO";
    const kind = asPhoto ? "PHOTO" : (DOCUMENT_KINDS.find((k) => k === text(formData, "kind")) ?? "OTHER");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size <= 0) throw new FormError("Choose a file.", "file");
    const item = await prisma.inventoryItem.findFirst({ where: { id: itemId, organizationId: actor.organizationId }, select: { name: true, photoFileId: true } });
    if (!item) return { status: "error", message: "We couldn't find this item. It may have been deleted — refresh the page." };
    let stored;
    try {
      stored = await storeInventoryItemFile({ organizationId: actor.organizationId, itemId, file, photo: asPhoto });
    } catch (error) {
      throw new FormError(error instanceof Error ? error.message : "The file could not be stored.", "file");
    }
    await prisma.$transaction(async (tx) => {
      const storedFileId = await createStoredFileRecord({ organizationId: actor.organizationId, meta: stored, uploadedByUserId: actor.userId }, tx);
      if (asPhoto) {
        await tx.inventoryItem.update({ where: { id: itemId }, data: { photoFileId: storedFileId } });
        if (item.photoFileId) await tx.storedFile.update({ where: { id: item.photoFileId }, data: { archivedAt: new Date() } });
      } else {
        await tx.inventoryItemDocument.create({ data: { itemId, storedFileId, kind, notes: text(formData, "notes", 300), createdByUserId: actor.userId } });
      }
      await auditItem(tx, formData, actor, itemId, asPhoto ? "INVENTORY_PHOTO_SET" : "INVENTORY_DOCUMENT_ADDED", asPhoto ? `New photo for ${item.name}.` : `Attached ${stored.fileName} to ${item.name}.`, { fileName: stored.fileName, kind });
    });
    refresh(itemId);
    return { status: "success", message: asPhoto ? "Photo saved." : "Document attached." };
  } catch (error) {
    return fail(error, "The file could not be uploaded.");
  }
}

export async function removeItemDocument(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = required(formData, "id", "a document");
    const doc = await prisma.inventoryItemDocument.findFirst({ where: { id, item: { organizationId: actor.organizationId } }, include: { storedFile: { select: { fileName: true } } } });
    if (!doc) return { status: "error", message: "We couldn't find this document. It may have been deleted — refresh the page." };
    await prisma.$transaction(async (tx) => {
      await tx.inventoryItemDocument.delete({ where: { id } });
      await tx.storedFile.update({ where: { id: doc.storedFileId }, data: { archivedAt: new Date() } });
      await auditItem(tx, formData, actor, doc.itemId, "INVENTORY_DOCUMENT_REMOVED", `Removed ${doc.storedFile.fileName}.`);
    });
    refresh(doc.itemId);
    return { status: "success", message: "Document removed." };
  } catch (error) {
    return fail(error, "The document could not be removed.");
  }
}
