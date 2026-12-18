"use server";

import type { Prisma } from "@/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isUniqueConstraintError } from "@/src/lib/db-concurrency";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireConsumablesActor } from "@/src/modules/consumables/data/consumables-access";
import {
  parseColour,
  parseMoney,
  parseWhole,
  STARTER_CATEGORIES,
} from "@/src/modules/consumables/lib/consumable-rules";
import {
  CONSUMABLES_SETTING_CODE,
  parseConsumablesSettings,
} from "@/src/modules/consumables/lib/consumables-settings";

export type ConsumablesFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

class FormError extends Error {
  constructor(message: string, readonly field?: string) {
    super(message);
  }
}

const text = (formData: FormData, name: string, max = 200) => {
  const value = formData.get(name);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) throw new FormError(`Keep it under ${max} characters.`, name);
  return trimmed;
};
const checked = (formData: FormData, name: string) => formData.get(name) === "on" || formData.get(name) === "true";

function fail(error: unknown, fallback: string): ConsumablesFormState {
  if (error instanceof FormError) {
    return { status: "error", message: error.message, fieldErrors: error.field ? { [error.field]: error.message } : undefined };
  }
  if (isUniqueConstraintError(error)) return { status: "error", message: "That name, part number or barcode is already used." };
  console.error(fallback, error);
  return { status: "error", message: fallback };
}

function revalidateConsumables(...paths: string[]) {
  revalidatePath("/assets/consumables");
  revalidatePath("/assets/consumables/setup", "layout");
  for (const path of paths) revalidatePath(path);
}

async function audit(
  formData: FormData,
  actor: { userId: string; organizationId: string },
  action: string,
  entityType: string,
  entityId: string,
  description: string,
  newValues?: Record<string, unknown>,
  oldValues?: Record<string, unknown>,
) {
  await recordAuditEvent(prisma, {
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: "assets",
    action,
    entityType,
    entityId,
    description,
    newValues: newValues as Prisma.InputJsonValue | undefined,
    oldValues: oldValues as Prisma.InputJsonValue | undefined,
    ...(await getAuditRequestMetadata(formData)),
  });
}

// ─── Categories ──────────────────────────────────────────────────────────────

export async function addStarterCategories(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const existing = await prisma.consumableCategory.findMany({
      where: { organizationId: actor.organizationId },
      select: { name: true },
    });
    const have = new Set(existing.map((c) => c.name.toLowerCase()));
    const missing = STARTER_CATEGORIES.filter((c) => !have.has(c.name.toLowerCase()));
    if (missing.length === 0) return { status: "success", message: "The usual categories are already there." };
    await prisma.consumableCategory.createMany({
      data: missing.map((c, index) => ({ organizationId: actor.organizationId, ...c, sortOrder: existing.length + index })),
      skipDuplicates: true,
    });
    await audit(formData, actor, "CONSUMABLE_CATEGORIES_ADDED", "ConsumableCategory", actor.organizationId, `Added ${missing.length} supply categories.`, {
      names: missing.map((c) => c.name),
    });
    revalidateConsumables();
    return { status: "success", message: `Added ${missing.length} categories.` };
  } catch (error) {
    return fail(error, "The categories could not be added.");
  }
}

export async function saveCategory(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const id = text(formData, "id");
    const name = text(formData, "name", 80);
    if (!name) throw new FormError("Enter a name.", "name");
    const data = {
      name,
      hasColour: checked(formData, "hasColour"),
      hasYield: checked(formData, "hasYield"),
      isActive: id ? checked(formData, "isActive") : true,
    };
    if (id) {
      const before = await prisma.consumableCategory.findFirst({ where: { id, organizationId: actor.organizationId } });
      if (!before) throw new FormError("That category was not found.");
      await prisma.consumableCategory.update({ where: { id }, data });
      await audit(formData, actor, "CONSUMABLE_CATEGORY_UPDATED", "ConsumableCategory", id, `Updated supply category ${name}.`, data, before);
    } else {
      const count = await prisma.consumableCategory.count({ where: { organizationId: actor.organizationId } });
      const row = await prisma.consumableCategory.create({
        data: { ...data, organizationId: actor.organizationId, sortOrder: count },
      });
      await audit(formData, actor, "CONSUMABLE_CATEGORY_CREATED", "ConsumableCategory", row.id, `Added supply category ${name}.`, data);
    }
    revalidateConsumables();
    return { status: "success", message: id ? "Category saved." : `Added ${name}.` };
  } catch (error) {
    return fail(error, "The category could not be saved.");
  }
}

// ─── Suppliers ───────────────────────────────────────────────────────────────

export async function saveSupplier(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const id = text(formData, "id");
    const name = text(formData, "name", 120);
    if (!name) throw new FormError("Enter the supplier's name.", "name");
    const leadRaw = text(formData, "leadTimeDays");
    const leadTimeDays = leadRaw ? parseWhole(leadRaw, { min: 0, max: 365 }) : null;
    if (leadRaw && leadTimeDays === null) throw new FormError("Lead time is whole days, 0 to 365.", "leadTimeDays");
    const email = text(formData, "email", 200);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FormError("Enter a valid email address.", "email");
    const data = {
      name,
      contactName: text(formData, "contactName", 120),
      phone: text(formData, "phone", 60),
      email,
      website: text(formData, "website", 200),
      leadTimeDays,
      notes: text(formData, "notes", 2000),
      isActive: id ? checked(formData, "isActive") : true,
    };
    let supplierId = id;
    if (id) {
      const before = await prisma.supplier.findFirst({ where: { id, organizationId: actor.organizationId } });
      if (!before) throw new FormError("That supplier was not found.");
      await prisma.supplier.update({ where: { id }, data });
      await audit(formData, actor, "SUPPLIER_UPDATED", "Supplier", id, `Updated supplier ${name}.`, data, before);
    } else {
      const row = await prisma.supplier.create({ data: { ...data, organizationId: actor.organizationId } });
      supplierId = row.id;
      await audit(formData, actor, "SUPPLIER_CREATED", "Supplier", row.id, `Added supplier ${name}.`, data);
    }
    revalidateConsumables(`/assets/consumables/setup/suppliers`);
    return { status: "success", message: id ? "Supplier saved." : `Added ${name}.${supplierId ? "" : ""}` };
  } catch (error) {
    return fail(error, "The supplier could not be saved.");
  }
}

// ─── Stores ──────────────────────────────────────────────────────────────────

export async function addStore(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const locationId = text(formData, "locationId");
    if (!locationId) throw new FormError("Choose a location.", "locationId");
    const location = await prisma.location.findFirst({
      where: { id: locationId, organizationId: actor.organizationId },
      select: { name: true },
    });
    if (!location) throw new FormError("That location was not found.");
    const count = await prisma.consumableStore.count({ where: { organizationId: actor.organizationId } });
    await prisma.consumableStore.create({
      data: { organizationId: actor.organizationId, locationId, isDefault: count === 0 },
    });
    await audit(formData, actor, "CONSUMABLE_STORE_ADDED", "ConsumableStore", locationId, `${location.name} now holds supplies.`);
    revalidateConsumables(`/assets/consumables/setup/stores`);
    return { status: "success", message: `${location.name} added as a store.` };
  } catch (error) {
    if (isUniqueConstraintError(error)) return { status: "error", message: "That location is already a store." };
    return fail(error, "The store could not be added.");
  }
}

export async function setDefaultStore(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const locationId = text(formData, "locationId");
    const store = locationId
      ? await prisma.consumableStore.findFirst({ where: { organizationId: actor.organizationId, locationId } })
      : null;
    if (!store) throw new FormError("That store was not found.");
    await prisma.$transaction([
      prisma.consumableStore.updateMany({ where: { organizationId: actor.organizationId, isDefault: true }, data: { isDefault: false } }),
      prisma.consumableStore.update({ where: { id: store.id }, data: { isDefault: true } }),
    ]);
    await audit(formData, actor, "CONSUMABLE_STORE_DEFAULT", "ConsumableStore", store.locationId, "Changed the main store.");
    revalidateConsumables(`/assets/consumables/setup/stores`);
    return { status: "success", message: "Main store changed." };
  } catch (error) {
    return fail(error, "The main store could not be changed.");
  }
}

export async function removeStore(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const locationId = text(formData, "locationId");
    const store = locationId
      ? await prisma.consumableStore.findFirst({
          where: { organizationId: actor.organizationId, locationId },
          include: { location: { select: { name: true } } },
        })
      : null;
    if (!store) throw new FormError("That store was not found.");
    const stock = await prisma.consumableMovement.groupBy({
      by: ["itemId"],
      where: { organizationId: actor.organizationId, locationId: store.locationId },
      _sum: { quantity: true },
    });
    if (stock.some((s) => (s._sum.quantity ?? 0) !== 0)) {
      throw new FormError(`${store.location.name} still holds stock. Move or write it off first.`);
    }
    await prisma.$transaction([
      prisma.consumableStockLevel.deleteMany({ where: { organizationId: actor.organizationId, locationId: store.locationId } }),
      prisma.consumableStore.delete({ where: { id: store.id } }),
    ]);
    await audit(formData, actor, "CONSUMABLE_STORE_REMOVED", "ConsumableStore", store.locationId, `${store.location.name} no longer holds supplies.`);
    revalidateConsumables(`/assets/consumables/setup/stores`);
    return { status: "success", message: `${store.location.name} is no longer a store. Its history stays.` };
  } catch (error) {
    return fail(error, "The store could not be removed.");
  }
}

// ─── Items ───────────────────────────────────────────────────────────────────

/** Create or edit an item. A new item can take its first levels and supplier in the same form. */
export async function saveItem(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  let savedId: string;
  try {
    const id = text(formData, "id");
    const name = text(formData, "name", 160);
    if (!name) throw new FormError("Enter the item's name.", "name");
    const categoryId = text(formData, "categoryId");
    const category = categoryId
      ? await prisma.consumableCategory.findFirst({ where: { id: categoryId, organizationId: actor.organizationId } })
      : null;
    if (!category) throw new FormError("Choose a category.", "categoryId");
    const unitsRaw = text(formData, "unitsPerPurchase");
    const unitsPerPurchase = unitsRaw ? parseWhole(unitsRaw, { min: 1, max: 10_000 }) : 1;
    if (unitsPerPurchase === null) throw new FormError("Units per pack is a whole number of at least 1.", "unitsPerPurchase");
    const yieldRaw = text(formData, "ratedYield");
    const ratedYield = yieldRaw ? parseWhole(yieldRaw, { min: 1, max: 10_000_000 }) : null;
    if (yieldRaw && ratedYield === null) throw new FormError("Rated pages must be a whole number.", "ratedYield");
    const costRaw = text(formData, "standardCost");
    const standardCost = costRaw ? parseMoney(costRaw) : null;
    if (costRaw && standardCost === null) throw new FormError("Enter a valid cost.", "standardCost");
    const colourRaw = text(formData, "colour");
    const colour = colourRaw ? parseColour(colourRaw) : null;
    if (colourRaw && !colour) throw new FormError("Choose a colour from the list.", "colour");
    const data = {
      name,
      categoryId: category.id,
      partNumber: text(formData, "partNumber", 80),
      barcode: text(formData, "barcode", 80),
      unit: text(formData, "unit", 30) ?? "each",
      purchaseUnit: text(formData, "purchaseUnit", 30),
      unitsPerPurchase,
      colour: category.hasColour ? colour : null,
      ratedYield: category.hasYield ? ratedYield : null,
      tracksExpiry: checked(formData, "tracksExpiry"),
      vendorSupplied: checked(formData, "vendorSupplied"),
      standardCost,
      notes: text(formData, "notes", 2000),
      isActive: id ? checked(formData, "isActive") : true,
    };

    if (id) {
      const before = await prisma.consumableItem.findFirst({ where: { id, organizationId: actor.organizationId } });
      if (!before) throw new FormError("That item was not found.");
      await prisma.consumableItem.update({ where: { id }, data });
      await audit(formData, actor, "CONSUMABLE_ITEM_UPDATED", "ConsumableItem", id, `Updated ${name}.`, data, before);
      savedId = id;
    } else {
      const supplierId = text(formData, "supplierId");
      const price = text(formData, "price") ? parseMoney(formData.get("price")) : null;
      if (text(formData, "price") && price === null) throw new FormError("Enter a valid price.", "price");
      if (supplierId) {
        const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, organizationId: actor.organizationId } });
        if (!supplier) throw new FormError("That supplier was not found.", "supplierId");
      }
      const storeId = text(formData, "storeId");
      const low = parseWhole(formData.get("lowLevel")) ?? 0;
      const reorder = parseWhole(formData.get("reorderPoint")) ?? 0;
      const max = parseWhole(formData.get("maxLevel")) ?? 0;
      if (max > 0 && (low > max || reorder > max)) throw new FormError("The maximum must be at least the low level and reorder point.", "maxLevel");
      const modelName = text(formData, "fitModel", 120);
      const row = await prisma.$transaction(async (tx) => {
        const item = await tx.consumableItem.create({
          data: { ...data, organizationId: actor.organizationId, createdByUserId: actor.userId },
        });
        if (supplierId) {
          await tx.consumableItemSupplier.create({ data: { itemId: item.id, supplierId, price, isPreferred: true } });
        }
        if (storeId && (low || reorder || max)) {
          const store = await tx.consumableStore.findFirst({ where: { organizationId: actor.organizationId, locationId: storeId } });
          if (store) {
            await tx.consumableStockLevel.create({
              data: { organizationId: actor.organizationId, itemId: item.id, locationId: storeId, lowLevel: low, reorderPoint: Math.max(reorder, low), maxLevel: max },
            });
          }
        }
        if (modelName) {
          await tx.consumableFit.create({
            data: { organizationId: actor.organizationId, itemId: item.id, modelName, manufacturer: text(formData, "fitManufacturer", 120), createdByUserId: actor.userId },
          });
        }
        return item;
      });
      await audit(formData, actor, "CONSUMABLE_ITEM_CREATED", "ConsumableItem", row.id, `Added ${name}.`, { ...data, supplierId, price, storeId, low, reorder, max, modelName });
      savedId = row.id;
    }
  } catch (error) {
    return fail(error, "The item could not be saved.");
  }
  revalidateConsumables(`/assets/consumables/${savedId}`);
  redirect(`/assets/consumables/${savedId}`);
}

// ─── What fits what ──────────────────────────────────────────────────────────

/** Link an item to a machine model (every machine of that model) or to one machine. */
export async function addFit(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const itemId = text(formData, "itemId");
    const item = itemId ? await prisma.consumableItem.findFirst({ where: { id: itemId, organizationId: actor.organizationId }, select: { id: true, name: true } }) : null;
    if (!item) throw new FormError("That item was not found.");
    const assetId = text(formData, "assetId");
    let manufacturer: string | null = null;
    let modelName: string | null = null;
    let label: string;
    if (assetId) {
      const asset = await prisma.asset.findFirst({
        where: { AND: [await assetWhereFor("view"), { id: assetId, organizationId: actor.organizationId }] },
        select: { assetNumber: true },
      });
      if (!asset) throw new FormError("That machine was not found.", "assetId");
      label = asset.assetNumber;
    } else {
      modelName = text(formData, "modelName", 120);
      if (!modelName) throw new FormError("Enter the machine model, or choose one machine.", "modelName");
      manufacturer = text(formData, "manufacturer", 120);
      label = [manufacturer, modelName].filter(Boolean).join(" ");
    }
    const dup = await prisma.consumableFit.findFirst({
      where: {
        itemId: item.id,
        ...(assetId ? { assetId } : { assetId: null, modelName: { equals: modelName!, mode: "insensitive" } }),
      },
      select: { id: true },
    });
    if (dup) return { status: "success", message: `${item.name} is already linked to ${label}.` };
    const fit = await prisma.consumableFit.create({
      data: { organizationId: actor.organizationId, itemId: item.id, assetId, manufacturer, modelName, createdByUserId: actor.userId },
    });
    await audit(formData, actor, "CONSUMABLE_FIT_ADDED", "ConsumableFit", fit.id, `${item.name} fits ${label}.`, { itemId, assetId, manufacturer, modelName });
    revalidateConsumables(`/assets/consumables/${item.id}`);
    if (assetId) revalidatePath(`/assets/${assetId}`);
    return { status: "success", message: `${item.name} now shows for ${label}.` };
  } catch (error) {
    return fail(error, "The link could not be saved.");
  }
}

export async function removeFit(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const id = text(formData, "id");
    const fit = id
      ? await prisma.consumableFit.findFirst({ where: { id, organizationId: actor.organizationId }, include: { item: { select: { name: true } } } })
      : null;
    if (!fit) throw new FormError("That link was not found.");
    await prisma.consumableFit.delete({ where: { id: fit.id } });
    await audit(formData, actor, "CONSUMABLE_FIT_REMOVED", "ConsumableFit", fit.id, `${fit.item.name} no longer linked to ${fit.modelName ?? "a machine"}.`, undefined, fit);
    revalidateConsumables(`/assets/consumables/${fit.itemId}`);
    if (fit.assetId) revalidatePath(`/assets/${fit.assetId}`);
    return { status: "success", message: "Link removed." };
  } catch (error) {
    return fail(error, "The link could not be removed.");
  }
}

// ─── Suppliers of an item ────────────────────────────────────────────────────

export async function saveItemSupplier(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const itemId = text(formData, "itemId");
    const supplierId = text(formData, "supplierId");
    const [item, supplier] = await Promise.all([
      itemId ? prisma.consumableItem.findFirst({ where: { id: itemId, organizationId: actor.organizationId }, select: { id: true, name: true } }) : null,
      supplierId ? prisma.supplier.findFirst({ where: { id: supplierId, organizationId: actor.organizationId }, select: { id: true, name: true } }) : null,
    ]);
    if (!item) throw new FormError("That item was not found.");
    if (!supplier) throw new FormError("Choose a supplier.", "supplierId");
    const priceRaw = text(formData, "price");
    const price = priceRaw ? parseMoney(priceRaw) : null;
    if (priceRaw && price === null) throw new FormError("Enter a valid price.", "price");
    const isPreferred = checked(formData, "isPreferred");
    const data = { supplierPartNumber: text(formData, "supplierPartNumber", 80), price, isPreferred };
    await prisma.$transaction(async (tx) => {
      if (isPreferred) await tx.consumableItemSupplier.updateMany({ where: { itemId: item.id }, data: { isPreferred: false } });
      await tx.consumableItemSupplier.upsert({
        where: { itemId_supplierId: { itemId: item.id, supplierId: supplier.id } },
        create: { itemId: item.id, supplierId: supplier.id, ...data },
        update: data,
      });
    });
    await audit(formData, actor, "CONSUMABLE_SUPPLIER_LINKED", "ConsumableItem", item.id, `${supplier.name} sells ${item.name}.`, data);
    revalidateConsumables(`/assets/consumables/${item.id}`);
    return { status: "success", message: `Saved ${supplier.name} for ${item.name}.` };
  } catch (error) {
    return fail(error, "The supplier could not be saved for this item.");
  }
}

export async function removeItemSupplier(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const id = text(formData, "id");
    const link = id
      ? await prisma.consumableItemSupplier.findFirst({ where: { id, item: { organizationId: actor.organizationId } }, include: { item: { select: { name: true } }, supplier: { select: { name: true } } } })
      : null;
    if (!link) throw new FormError("That supplier link was not found.");
    await prisma.consumableItemSupplier.delete({ where: { id: link.id } });
    await audit(formData, actor, "CONSUMABLE_SUPPLIER_UNLINKED", "ConsumableItem", link.itemId, `${link.supplier.name} no longer listed for ${link.item.name}.`);
    revalidateConsumables(`/assets/consumables/${link.itemId}`);
    return { status: "success", message: "Supplier removed from this item." };
  } catch (error) {
    return fail(error, "The supplier could not be removed.");
  }
}

// ─── Stock levels ────────────────────────────────────────────────────────────

/**
 * Save levels for many items in one store. Field names:
 * `low.<itemId>`, `reorder.<itemId>`, `max.<itemId>`, `mode.<itemId>`,
 * `qty.<itemId>`, `alerts.<itemId>`, `shelf.<itemId>`; `items` lists the ids
 * on the form. Only rows that changed are written.
 */
export async function saveStockLevels(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const locationId = text(formData, "locationId");
    const store = locationId
      ? await prisma.consumableStore.findFirst({ where: { organizationId: actor.organizationId, locationId }, include: { location: { select: { name: true } } } })
      : null;
    if (!store) throw new FormError("Choose a store.");
    const ids = String(formData.get("items") ?? "").split(",").filter(Boolean);
    const items = await prisma.consumableItem.findMany({
      where: { organizationId: actor.organizationId, id: { in: ids } },
      select: { id: true, name: true, levels: { where: { locationId: store.locationId } } },
    });
    let changed = 0;
    const changes: Record<string, unknown>[] = [];
    for (const item of items) {
      const read = (prefix: string) => {
        const raw = formData.get(`${prefix}.${item.id}`);
        if (raw === null || raw === "") return 0;
        const n = parseWhole(raw, { min: 0, max: 1_000_000 });
        if (n === null) throw new FormError(`${item.name}: levels are whole numbers, 0 or more.`);
        return n;
      };
      const lowLevel = read("low");
      const reorderPoint = read("reorder");
      const maxLevel = read("max");
      const reorderMode = formData.get(`mode.${item.id}`) === "FIXED" ? "FIXED" : "UP_TO_MAX";
      const reorderQty = reorderMode === "FIXED" ? read("qty") || null : null;
      if (reorderMode === "FIXED" && !reorderQty) throw new FormError(`${item.name}: enter the fixed amount to order.`);
      if (maxLevel > 0 && (lowLevel > maxLevel || reorderPoint > maxLevel)) {
        throw new FormError(`${item.name}: the maximum must be at least the low level and the reorder point.`);
      }
      const alertsOn = formData.get(`alerts.${item.id}`) === "on";
      const shelfRaw = formData.get(`shelf.${item.id}`);
      const shelf = typeof shelfRaw === "string" && shelfRaw.trim() ? shelfRaw.trim().slice(0, 40) : null;
      const before = item.levels[0];
      const next = { lowLevel, reorderPoint, maxLevel, reorderMode, reorderQty, alertsOn, shelf };
      const same =
        before &&
        before.lowLevel === lowLevel &&
        before.reorderPoint === reorderPoint &&
        before.maxLevel === maxLevel &&
        before.reorderMode === reorderMode &&
        before.reorderQty === reorderQty &&
        before.alertsOn === alertsOn &&
        before.shelf === shelf;
      const empty = !before && !lowLevel && !reorderPoint && !maxLevel && !shelf;
      if (same || empty) continue;
      await prisma.consumableStockLevel.upsert({
        where: { itemId_locationId: { itemId: item.id, locationId: store.locationId } },
        create: { organizationId: actor.organizationId, itemId: item.id, locationId: store.locationId, ...next },
        update: next,
      });
      changes.push({ itemId: item.id, name: item.name, before: before ?? null, after: next });
      changed += 1;
    }
    if (changed === 0) return { status: "success", message: "Nothing changed." };
    await audit(formData, actor, "CONSUMABLE_LEVELS_SAVED", "ConsumableStore", store.locationId, `Changed stock levels for ${changed} item${changed === 1 ? "" : "s"} in ${store.location.name}.`, { changes });
    revalidateConsumables("/assets/consumables/setup/levels", "/assets/consumables/reorder");
    return { status: "success", message: `Saved levels for ${changed} item${changed === 1 ? "" : "s"}.` };
  } catch (error) {
    return fail(error, "The levels could not be saved.");
  }
}

// ─── Settings ────────────────────────────────────────────────────────────────

export async function saveConsumablesSettings(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const num = (name: string, min: number, max: number, label: string) => {
      const raw = formData.get(name);
      const n = raw === null || raw === "" ? 0 : Number(String(raw).replace(/,/g, ""));
      if (!Number.isFinite(n) || n < min || n > max) throw new FormError(`${label} must be from ${min} to ${max}.`, name);
      return n;
    };
    const value = parseConsumablesSettings({
      notifyLowStock: checked(formData, "notifyLowStock"),
      emailLowStock: checked(formData, "emailLowStock"),
      autoApproveUpTo: num("autoApproveUpTo", 0, 10_000_000, "The approval limit"),
      earlySwapPercent: num("earlySwapPercent", 1, 100, "The early swap share"),
      expiryWarningDays: num("expiryWarningDays", 1, 365, "The expiry warning"),
    });
    const before = await prisma.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: actor.organizationId, settingCode: CONSUMABLES_SETTING_CODE } },
      select: { value: true },
    });
    await prisma.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId: actor.organizationId, settingCode: CONSUMABLES_SETTING_CODE } },
      update: { value, version: { increment: 1 }, status: "ACTIVE" },
      create: {
        organizationId: actor.organizationId,
        settingCode: CONSUMABLES_SETTING_CODE,
        moduleKey: "assets",
        name: "Consumables alerts and orders",
        description: "Low-stock alerts, order approval and early-swap checks for supplies.",
        dataType: SettingDataType.JSON,
        value,
        status: "ACTIVE",
      },
    });
    await audit(formData, actor, "CONSUMABLES_SETTINGS_SAVED", "DomainSetting", CONSUMABLES_SETTING_CODE, "Changed supplies alerts and orders.", value, (before?.value as Record<string, unknown>) ?? undefined);
    revalidateConsumables("/assets/consumables/setup/alerts");
    return { status: "success", message: "Saved." };
  } catch (error) {
    return fail(error, "The settings could not be saved.");
  }
}

// ─── Kits ────────────────────────────────────────────────────────────────────

/** A named set of supplies issued together (a new starter's desk pack, a cleaning kit). */
export async function saveKit(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const id = text(formData, "id");
    const name = text(formData, "name", 120);
    if (!name) throw new FormError("Name the kit.", "name");
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(formData.get("lines") ?? "[]"));
    } catch {
      parsed = null;
    }
    if (!Array.isArray(parsed)) throw new FormError("The kit's items could not be read.");
    const lines: { itemId: string; quantity: number }[] = [];
    for (const entry of parsed) {
      const e = (entry ?? {}) as Record<string, unknown>;
      const quantity = parseWhole(String(e.quantity ?? ""), { min: 1, max: 1000 });
      if (typeof e.itemId !== "string" || quantity === null) throw new FormError("Every item needs a quantity of 1 or more.");
      if (lines.some((l) => l.itemId === e.itemId)) throw new FormError("An item is in the kit twice.");
      lines.push({ itemId: e.itemId, quantity });
    }
    if (lines.length === 0) throw new FormError("Add at least one item to the kit.");
    const found = await prisma.consumableItem.count({ where: { organizationId: actor.organizationId, id: { in: lines.map((l) => l.itemId) } } });
    if (found !== lines.length) throw new FormError("An item was not found. Reload the page.");
    const data = {
      name,
      description: text(formData, "description", 500),
      forNewStarters: checked(formData, "forNewStarters"),
      isActive: id ? checked(formData, "isActive") : true,
    };
    if (id) {
      const before = await prisma.consumableKit.findFirst({ where: { id, organizationId: actor.organizationId } });
      if (!before) throw new FormError("That kit was not found.");
      await prisma.$transaction([
        prisma.consumableKit.update({ where: { id }, data }),
        prisma.consumableKitLine.deleteMany({ where: { kitId: id } }),
        prisma.consumableKitLine.createMany({ data: lines.map((l) => ({ ...l, kitId: id })) }),
      ]);
      await audit(formData, actor, "CONSUMABLE_KIT_UPDATED", "ConsumableKit", id, `Updated kit ${name}.`, { ...data, lines }, before);
    } else {
      const row = await prisma.consumableKit.create({
        data: { ...data, organizationId: actor.organizationId, lines: { create: lines } },
      });
      await audit(formData, actor, "CONSUMABLE_KIT_CREATED", "ConsumableKit", row.id, `Added kit ${name}.`, { ...data, lines });
    }
    revalidateConsumables("/assets/consumables/setup/kits");
    return { status: "success", message: id ? "Kit saved." : `Added ${name}.` };
  } catch (error) {
    if (isUniqueConstraintError(error)) return { status: "error", message: "There is already a kit with that name.", fieldErrors: { name: "Already used." } };
    return fail(error, "The kit could not be saved.");
  }
}

// ─── Department budgets ──────────────────────────────────────────────────────

/** Yearly supplies budget per department (blank removes it). */
export async function saveBudgets(_prev: ConsumablesFormState, formData: FormData): Promise<ConsumablesFormState> {
  const actor = await requireConsumablesActor();
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const year = parseWhole(text(formData, "year") ?? "", { min: 2000, max: 2100 });
    if (year === null) throw new FormError("Choose a year.");
    const departments = await prisma.department.findMany({ where: { organizationId: actor.organizationId }, select: { id: true } });
    const known = new Set(departments.map((d) => d.id));
    let saved = 0;
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("budget.") || typeof value !== "string") continue;
      const departmentId = key.slice("budget.".length);
      if (!known.has(departmentId)) continue;
      const raw = value.trim();
      if (!raw) {
        const removed = await prisma.consumableBudget.deleteMany({ where: { organizationId: actor.organizationId, departmentId, year } });
        saved += removed.count;
        continue;
      }
      const amount = parseMoney(raw);
      if (amount === null || Number.isNaN(amount) || amount < 0) throw new FormError("Budgets are amounts of 0 or more.");
      const existing = await prisma.consumableBudget.findFirst({ where: { organizationId: actor.organizationId, departmentId, year }, select: { id: true, amount: true } });
      if (existing && Number(existing.amount) === amount) continue;
      if (existing) await prisma.consumableBudget.update({ where: { id: existing.id }, data: { amount } });
      else await prisma.consumableBudget.create({ data: { organizationId: actor.organizationId, departmentId, year, amount } });
      saved += 1;
    }
    if (saved) await audit(formData, actor, "CONSUMABLE_BUDGETS_SAVED", "ConsumableBudget", String(year), `Saved ${year} supplies budgets.`, { year, changed: saved });
    revalidateConsumables("/assets/consumables/setup/budgets", "/reports/assets/consumables-usage");
    return { status: "success", message: saved ? `${year} budgets saved.` : "Nothing changed." };
  } catch (error) {
    return fail(error, "The budgets could not be saved.");
  }
}
