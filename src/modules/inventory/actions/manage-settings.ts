"use server";

import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { INVENTORY_DENIED, requireInventoryActor, requireStockActor, type InventoryPermission } from "@/src/modules/inventory/data/inventory-access";
import { isIssueStyle } from "@/src/modules/inventory/lib/issue-style";
import { checked, fail, FormError, quantity, required, text, wholeNumber, type InventoryFormState } from "@/src/modules/inventory/lib/form-state";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { levelsError } from "@/src/modules/inventory/lib/levels";
import { isWithin } from "@/src/modules/inventory/lib/stock-registers";
import { FIELD_TYPES, fieldKey, STARTER_CATEGORIES, STARTER_UNITS, type FieldType } from "@/src/modules/inventory/lib/starters";

type Actor = { userId: string; organizationId: string };

async function gate(permission: InventoryPermission): Promise<Actor | InventoryFormState> {
  const actor = await requireInventoryActor(permission);
  if (!actor.ok) return { status: "error", message: actor.message };
  return { userId: actor.userId, organizationId: actor.organizationId };
}
const refused = (a: Actor | InventoryFormState): a is InventoryFormState => "status" in a;

async function audit(formData: FormData, actor: Actor, action: string, entityType: string, entityId: string, description: string, newValues?: Record<string, unknown>) {
  await recordAuditEvent(prisma, {
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: "assets",
    action,
    entityType,
    entityId,
    description,
    newValues: newValues as Prisma.InputJsonValue | undefined,
    ...(await getAuditRequestMetadata(formData)),
  });
}

function refresh() {
  revalidatePath("/assets/inventory", "layout");
}

// ─── Starters ───────────────────────────────────────────────────────────────

/** The usual categories and units, added once (anything already there is kept). */
export async function addStarterSetup(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const added = await prisma.$transaction(async (tx) => {
      const [cats, units] = await Promise.all([
        tx.inventoryCategory.findMany({ where: { organizationId: actor.organizationId }, select: { id: true, name: true, parentId: true } }),
        tx.inventoryUnit.findMany({ where: { organizationId: actor.organizationId }, select: { code: true } }),
      ]);
      let categories = 0;
      for (const [index, starter] of STARTER_CATEGORIES.entries()) {
        let parent = cats.find((c) => !c.parentId && c.name.toLowerCase() === starter.name.toLowerCase());
        if (!parent) {
          parent = await tx.inventoryCategory.create({ data: { organizationId: actor.organizationId, name: starter.name, sortOrder: index }, select: { id: true, name: true, parentId: true } });
          categories++;
        }
        for (const [childIndex, child] of starter.children.entries()) {
          if (cats.some((c) => c.parentId === parent!.id && c.name.toLowerCase() === child.toLowerCase())) continue;
          await tx.inventoryCategory.create({ data: { organizationId: actor.organizationId, parentId: parent.id, name: child, sortOrder: childIndex } });
          categories++;
        }
      }
      const have = new Set(units.map((u) => u.code));
      const missingUnits = STARTER_UNITS.filter((u) => !have.has(u.code));
      if (missingUnits.length) {
        await tx.inventoryUnit.createMany({ data: missingUnits.map((u) => ({ organizationId: actor.organizationId, ...u, allowsFraction: u.allowsFraction ?? false })), skipDuplicates: true });
      }
      return { categories, units: missingUnits.length };
    });
    await audit(formData, actor, "INVENTORY_STARTERS_ADDED", "InventoryCategory", actor.organizationId, `Added ${added.categories} categories and ${added.units} units.`, added);
    refresh();
    if (added.categories + added.units === 0) return { status: "success", message: "The usual categories and units are already there." };
    return { status: "success", message: `Added ${added.categories} categories and ${added.units} units.` };
  } catch (error) {
    return fail(error, "The starter categories and units could not be added.");
  }
}

// ─── Categories ─────────────────────────────────────────────────────────────

export async function saveCategory(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = text(formData, "id");
    const name = required(formData, "name", "a name", 80);
    const parentId = text(formData, "parentId");
    const description = text(formData, "description", 300);
    const isActive = id ? checked(formData, "isActive") : true;
    if (parentId) {
      const all = await prisma.inventoryCategory.findMany({ where: { organizationId: actor.organizationId }, select: { id: true, parentId: true } });
      if (!all.some((c) => c.id === parentId)) throw new FormError("Choose a category from the list.", "parentId");
      // No loops: the new parent may not sit under this category.
      let cursor: string | null = parentId;
      for (let i = 0; cursor && i < 10; i++) {
        if (cursor === id) throw new FormError("A category can't sit under itself or one of its own subcategories.", "parentId");
        cursor = all.find((c) => c.id === cursor)?.parentId ?? null;
      }
    }
    // Who looks after it decides who can see and issue it: the same right as for assets.
    // The box is shown, and sent, only to people who hold that right.
    let managementGroupId: string | null | undefined;
    if (formData.has("managementGroupId")) {
      const assets = await getAssetAccess();
      if (!assets?.canEverywhere("configure_categories")) throw new FormError("Only someone who can set up registers may change who looks after stock.", "managementGroupId");
      managementGroupId = text(formData, "managementGroupId", 40);
      const current = id ? await prisma.inventoryCategory.findFirst({ where: { id, organizationId: actor.organizationId }, select: { managementGroupId: true } }) : null;
      if (
        managementGroupId &&
        managementGroupId !== current?.managementGroupId &&
        !(await prisma.assetManagementGroup.findFirst({ where: { id: managementGroupId, organizationId: actor.organizationId, isActive: true }, select: { id: true } }))
      ) {
        throw new FormError("Choose a register from the list.", "managementGroupId");
      }
    }
    // Empty: the same as its parent, or recorded as today.
    const chosenStyle = text(formData, "issueStyle", 20);
    if (chosenStyle && !isIssueStyle(chosenStyle)) throw new FormError("Choose how it is given out from the list.", "issueStyle");
    // The description has no box on this form: one saved earlier is kept.
    const data = { name, parentId, ...(formData.has("description") ? { description } : {}), ...(formData.has("issueStyle") ? { issueStyle: chosenStyle } : {}), isActive, ...(managementGroupId === undefined ? {} : { managementGroupId }) };
    if (id) {
      const updated = await prisma.inventoryCategory.updateMany({ where: { id, organizationId: actor.organizationId }, data });
      if (updated.count === 0) return { status: "error", message: "We couldn't find this category. It may have been deleted — refresh the page." };
      await audit(formData, actor, "INVENTORY_CATEGORY_UPDATED", "InventoryCategory", id, `Updated category ${name}.`, data);
    } else {
      const created = await prisma.inventoryCategory.create({ data: { organizationId: actor.organizationId, ...data }, select: { id: true } });
      await audit(formData, actor, "INVENTORY_CATEGORY_CREATED", "InventoryCategory", created.id, `Added category ${name}.`, data);
    }
    refresh();
    return { status: "success", message: id ? "Category saved." : `Added ${name}.` };
  } catch (error) {
    return fail(error, "The category could not be saved.");
  }
}

export async function deleteCategory(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  const deletion = await assertRecordDeletionAllowed(actor.organizationId);
  if (!deletion.ok) return { status: "error", message: deletion.message };
  try {
    const id = required(formData, "id", "a category");
    const category = await prisma.inventoryCategory.findFirst({
      where: { id, organizationId: actor.organizationId },
      select: { name: true, _count: { select: { items: true, children: true } } },
    });
    if (!category) return { status: "error", message: "We couldn't find this category. It may have been deleted — refresh the page." };
    if (category._count.items) return { status: "error", message: `${category.name} has ${category._count.items} item${category._count.items === 1 ? "" : "s"}. Move them first, or switch the category off.` };
    if (category._count.children) return { status: "error", message: `${category.name} has subcategories. Remove or move those first.` };
    await prisma.inventoryCategory.delete({ where: { id } });
    await audit(formData, actor, "INVENTORY_CATEGORY_DELETED", "InventoryCategory", id, `Deleted category ${category.name}.`);
    refresh();
    return { status: "success", message: `Deleted ${category.name}.` };
  } catch (error) {
    return fail(error, "The category could not be deleted.");
  }
}

// ─── Units ──────────────────────────────────────────────────────────────────

export async function saveUnit(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = text(formData, "id");
    const code = required(formData, "code", "a short code", 12).toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z0-9._-]+$/.test(code)) throw new FormError("Use letters and numbers only.", "code");
    const name = required(formData, "name", "a name", 40);
    const plural = text(formData, "plural", 40);
    const allowsFraction = checked(formData, "allowsFraction");
    const isActive = id ? checked(formData, "isActive") : true;
    const data = { code, name, plural, allowsFraction, isActive };
    if (id) {
      const unit = await prisma.inventoryUnit.findFirst({ where: { id, organizationId: actor.organizationId }, select: { allowsFraction: true } });
      if (!unit) return { status: "error", message: "We couldn't find this unit. It may have been deleted — refresh the page." };
      if (unit.allowsFraction && !allowsFraction) {
        // Whole units only from now on is safe only if no part quantities are held.
        const parts = await prisma.$queryRaw<{ n: bigint }[]>`
          SELECT COUNT(*) AS n FROM "inventory"."balances" b JOIN "inventory"."items" i ON i."id" = b."itemId"
          WHERE i."baseUnitId" = ${id} AND (b."onHand" <> trunc(b."onHand") OR b."reserved" <> trunc(b."reserved"))`;
        if (Number(parts[0]?.n ?? 0) > 0) throw new FormError("Some stock in this unit is held in part units, so it must keep allowing decimals.", "allowsFraction");
      }
      await prisma.inventoryUnit.update({ where: { id }, data });
      await audit(formData, actor, "INVENTORY_UNIT_UPDATED", "InventoryUnit", id, `Updated unit ${name}.`, data);
    } else {
      const created = await prisma.inventoryUnit.create({ data: { organizationId: actor.organizationId, ...data }, select: { id: true } });
      await audit(formData, actor, "INVENTORY_UNIT_CREATED", "InventoryUnit", created.id, `Added unit ${name}.`, data);
    }
    refresh();
    return { status: "success", message: id ? "Unit saved." : `Added ${name}.` };
  } catch (error) {
    return fail(error, "The unit could not be saved.");
  }
}

export async function deleteUnit(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  const deletion = await assertRecordDeletionAllowed(actor.organizationId);
  if (!deletion.ok) return { status: "error", message: deletion.message };
  try {
    const id = required(formData, "id", "a unit");
    const unit = await prisma.inventoryUnit.findFirst({
      where: { id, organizationId: actor.organizationId },
      select: { name: true, _count: { select: { baseFor: true, packs: true, lines: true } } },
    });
    if (!unit) return { status: "error", message: "We couldn't find this unit. It may have been deleted — refresh the page." };
    if (unit._count.baseFor || unit._count.packs || unit._count.lines) return { status: "error", message: `${unit.name} is used by items or movements. Switch it off instead.` };
    await prisma.inventoryUnit.delete({ where: { id } });
    await audit(formData, actor, "INVENTORY_UNIT_DELETED", "InventoryUnit", id, `Deleted unit ${unit.name}.`);
    refresh();
    return { status: "success", message: `Deleted ${unit.name}.` };
  } catch (error) {
    return fail(error, "The unit could not be deleted.");
  }
}

// ─── Suppliers ──────────────────────────────────────────────────────────────

export async function saveSupplier(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  try {
    const id = text(formData, "id");
    const email = text(formData, "email", 160);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FormError("Enter a valid email address.", "email");
    const data = {
      name: required(formData, "name", "a name", 120),
      contactName: text(formData, "contactName", 120),
      phone: text(formData, "phone", 40),
      email,
      website: text(formData, "website", 200),
      address: text(formData, "address", 300),
      leadTimeDays: wholeNumber(formData, "leadTimeDays", 365),
      notes: text(formData, "notes", 1000),
      isActive: id ? checked(formData, "isActive") : true,
    };
    if (id) {
      const updated = await prisma.inventorySupplier.updateMany({ where: { id, organizationId: actor.organizationId }, data });
      if (updated.count === 0) return { status: "error", message: "We couldn't find this supplier. It may have been deleted — refresh the page." };
      await audit(formData, actor, "INVENTORY_SUPPLIER_UPDATED", "InventorySupplier", id, `Updated supplier ${data.name}.`, data);
    } else {
      const created = await prisma.inventorySupplier.create({ data: { organizationId: actor.organizationId, ...data }, select: { id: true } });
      await audit(formData, actor, "INVENTORY_SUPPLIER_CREATED", "InventorySupplier", created.id, `Added supplier ${data.name}.`, data);
    }
    refresh();
    return { status: "success", message: id ? "Supplier saved." : `Added ${data.name}.` };
  } catch (error) {
    return fail(error, "The supplier could not be saved.");
  }
}

export async function deleteSupplier(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.items.manage");
  if (refused(actor)) return actor;
  const deletion = await assertRecordDeletionAllowed(actor.organizationId);
  if (!deletion.ok) return { status: "error", message: deletion.message };
  try {
    const id = required(formData, "id", "a supplier");
    const supplier = await prisma.inventorySupplier.findFirst({
      where: { id, organizationId: actor.organizationId },
      select: { name: true, _count: { select: { transactions: true, assets: true } } },
    });
    if (!supplier) return { status: "error", message: "We couldn't find this supplier. It may have been deleted — refresh the page." };
    if (supplier._count.transactions) return { status: "error", message: `${supplier.name} is on recorded deliveries. Switch it off instead.` };
    if (supplier._count.assets) {
      const n = supplier._count.assets;
      return { status: "error", message: `${supplier.name} is the supplier of ${n} asset${n === 1 ? "" : "s"}. Switch it off instead.` };
    }
    await prisma.inventorySupplier.delete({ where: { id } });
    await audit(formData, actor, "INVENTORY_SUPPLIER_DELETED", "InventorySupplier", id, `Deleted supplier ${supplier.name}.`);
    refresh();
    return { status: "success", message: `Deleted ${supplier.name}.` };
  } catch (error) {
    return fail(error, "The supplier could not be deleted.");
  }
}

// ─── Stock locations ────────────────────────────────────────────────────────

export async function addStockLocation(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.settings");
  if (refused(actor)) return actor;
  try {
    const locationId = required(formData, "locationId", "a location");
    const location = await prisma.location.findFirst({ where: { id: locationId, organizationId: actor.organizationId, status: "ACTIVE" }, select: { name: true } });
    if (!location) throw new FormError("Choose a location from the list.", "locationId");
    const any = await prisma.inventoryLocationSetting.count({ where: { organizationId: actor.organizationId, holdsStock: true } });
    await prisma.inventoryLocationSetting.upsert({
      where: { locationId },
      create: { locationId, organizationId: actor.organizationId, holdsStock: true, isDefault: any === 0 },
      update: { holdsStock: true },
    });
    await audit(formData, actor, "INVENTORY_LOCATION_ADDED", "InventoryLocationSetting", locationId, `${location.name} now holds stock.`);
    refresh();
    return { status: "success", message: `${location.name} now holds stock.` };
  } catch (error) {
    return fail(error, "The location could not be added.");
  }
}

export async function setDefaultStockLocation(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.settings");
  if (refused(actor)) return actor;
  try {
    const locationId = required(formData, "locationId", "a location");
    await prisma.$transaction(async (tx) => {
      const setting = await tx.inventoryLocationSetting.findFirst({ where: { locationId, organizationId: actor.organizationId, holdsStock: true } });
      if (!setting) throw new FormError("That location doesn't hold stock.");
      await tx.inventoryLocationSetting.updateMany({ where: { organizationId: actor.organizationId, isDefault: true }, data: { isDefault: false } });
      await tx.inventoryLocationSetting.update({ where: { locationId }, data: { isDefault: true } });
    });
    await audit(formData, actor, "INVENTORY_LOCATION_DEFAULT", "InventoryLocationSetting", locationId, "Changed the default stock location.");
    refresh();
    return { status: "success", message: "Default stock location changed." };
  } catch (error) {
    return fail(error, "The default could not be changed.");
  }
}

/** Stops a location holding stock. Refused while it still has some. */
export async function removeStockLocation(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.settings");
  if (refused(actor)) return actor;
  try {
    const locationId = required(formData, "locationId", "a location");
    const setting = await prisma.inventoryLocationSetting.findFirst({ where: { locationId, organizationId: actor.organizationId }, include: { location: { select: { name: true } } } });
    if (!setting) return { status: "error", message: "We couldn't find this location. It may have been deleted — refresh the page." };
    const held = await prisma.inventoryBalance.count({ where: { locationId, OR: [{ onHand: { gt: 0 } }, { reserved: { gt: 0 } }] } });
    if (held) return { status: "error", message: `${setting.location.name} still holds stock of ${held} item${held === 1 ? "" : "s"}. Transfer it out first.` };
    const used = await prisma.inventoryTransactionLine.count({ where: { OR: [{ fromLocationId: locationId }, { toLocationId: locationId }] } });
    // Never used: forget it. Used before: keep the row (history), just stop holding stock.
    if (used) await prisma.inventoryLocationSetting.update({ where: { locationId }, data: { holdsStock: false, isDefault: false } });
    else await prisma.inventoryLocationSetting.delete({ where: { locationId } });
    await audit(formData, actor, "INVENTORY_LOCATION_REMOVED", "InventoryLocationSetting", locationId, `${setting.location.name} no longer holds stock.`);
    refresh();
    return { status: "success", message: `${setting.location.name} no longer holds stock.` };
  } catch (error) {
    return fail(error, "The location could not be removed.");
  }
}

// ─── Custom fields ──────────────────────────────────────────────────────────

export async function saveFieldDefinition(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.settings");
  if (refused(actor)) return actor;
  try {
    const id = text(formData, "id");
    const label = required(formData, "label", "a label", 60);
    const fieldType = (text(formData, "fieldType") ?? "TEXT") as FieldType;
    if (!FIELD_TYPES.includes(fieldType)) throw new FormError("Choose a type.", "fieldType");
    const categoryId = text(formData, "categoryId");
    if (categoryId && !(await prisma.inventoryCategory.count({ where: { id: categoryId, organizationId: actor.organizationId } }))) {
      throw new FormError("Choose a category from the list.", "categoryId");
    }
    const options = fieldType === "SELECT"
      ? (text(formData, "options", 2000) ?? "").split(/\n|,/).map((o) => o.trim()).filter(Boolean)
      : null;
    if (fieldType === "SELECT" && (!options || options.length < 2)) throw new FormError("List at least two choices, one per line.", "options");
    const data = {
      label,
      fieldType,
      categoryId,
      required: checked(formData, "required"),
      unit: text(formData, "unit", 20),
      options: options ?? undefined,
      isActive: id ? checked(formData, "isActive") : true,
    };
    if (id) {
      const updated = await prisma.inventoryFieldDefinition.updateMany({ where: { id, organizationId: actor.organizationId }, data: { ...data, options: options ?? [] } });
      if (updated.count === 0) return { status: "error", message: "We couldn't find this field. It may have been deleted — refresh the page." };
      await audit(formData, actor, "INVENTORY_FIELD_UPDATED", "InventoryFieldDefinition", id, `Updated field ${label}.`);
    } else {
      const key = fieldKey(label);
      if (!key) throw new FormError("Use some letters or numbers in the label.", "label");
      const created = await prisma.inventoryFieldDefinition.create({ data: { organizationId: actor.organizationId, key, ...data }, select: { id: true } });
      await audit(formData, actor, "INVENTORY_FIELD_CREATED", "InventoryFieldDefinition", created.id, `Added field ${label}.`);
    }
    refresh();
    return { status: "success", message: id ? "Field saved." : `Added ${label}.` };
  } catch (error) {
    return fail(error, "The field could not be saved.");
  }
}

export async function deleteFieldDefinition(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await gate("inventory.settings");
  if (refused(actor)) return actor;
  const deletion = await assertRecordDeletionAllowed(actor.organizationId);
  if (!deletion.ok) return { status: "error", message: deletion.message };
  try {
    const id = required(formData, "id", "a field");
    const field = await prisma.inventoryFieldDefinition.findFirst({ where: { id, organizationId: actor.organizationId }, select: { key: true, label: true } });
    if (!field) return { status: "error", message: "We couldn't find this field. It may have been deleted — refresh the page." };
    const inUse = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*) AS n FROM "inventory"."items"
      WHERE "organizationId" = ${actor.organizationId} AND "attributes" ? ${field.key} AND "attributes"->>${field.key} IS NOT NULL`;
    if (Number(inUse[0]?.n ?? 0) > 0) return { status: "error", message: `Some items have a ${field.label.toLowerCase()} filled in. Switch the field off instead, so their values are kept.` };
    await prisma.inventoryFieldDefinition.delete({ where: { id } });
    await audit(formData, actor, "INVENTORY_FIELD_DELETED", "InventoryFieldDefinition", id, `Deleted field ${field.label}.`);
    refresh();
    return { status: "success", message: `Deleted ${field.label}.` };
  } catch (error) {
    return fail(error, "The field could not be deleted.");
  }
}

// ─── Stock levels ───────────────────────────────────────────────────────────

/**
 * Levels for the organisation, a category, an item, or an item at one
 * location. Blank fields fall back to the next level up; clearing them all
 * removes the row.
 */
export async function saveLevels(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await requireStockActor("inventory.thresholds.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const categoryId = text(formData, "categoryId");
    const itemId = text(formData, "itemId");
    const locationId = text(formData, "locationId");
    if (categoryId && itemId) throw new FormError("Levels are for a category or an item, not both.");
    if (locationId && !itemId) throw new FormError("Levels at a location are set on the item.");
    if (categoryId && !(await prisma.inventoryCategory.count({ where: { id: categoryId, organizationId: actor.organizationId } }))) return { status: "error", message: "We couldn't find this category. It may have been deleted — refresh the page." };
    if (itemId && !(await prisma.inventoryItem.count({ where: { id: itemId, organizationId: actor.organizationId } }))) return { status: "error", message: "We couldn't find this item. It may have been deleted — refresh the page." };
    if (actor.within) {
      // A register manager sets levels on items their register looks after; a category's or the organisation's cover more than that.
      const item = itemId ? await prisma.inventoryItem.findFirst({ where: { id: itemId, organizationId: actor.organizationId }, select: { categoryId: true } }) : null;
      if (!item || !isWithin(actor.within, item.categoryId)) return { status: "error", message: INVENTORY_DENIED };
    }
    if (locationId && !(await prisma.inventoryLocationSetting.count({ where: { locationId, organizationId: actor.organizationId } }))) return { status: "error", message: "That location doesn't hold stock." };
    const values = {
      earlyWarnAt: quantity(formData, "earlyWarnAt"),
      reorderAt: quantity(formData, "reorderAt"),
      criticalAt: quantity(formData, "criticalAt"),
      minLevel: quantity(formData, "minLevel"),
      maxLevel: quantity(formData, "maxLevel"),
      reorderQuantity: quantity(formData, "reorderQuantity"),
    };
    const problem = levelsError(values);
    if (problem) throw new FormError(problem);
    const alertsOn = formData.has("alertsOnPresent") ? checked(formData, "alertsOn") : true;
    const scope = { organizationId: actor.organizationId, categoryId, itemId, locationId };
    const empty = Object.values(values).every((v) => v === null) && alertsOn;
    const existing = await prisma.inventoryReorderPolicy.findFirst({ where: scope, select: { id: true } });
    const data = {
      ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === null ? null : String(v)])),
      alertsOn,
      updatedByUserId: actor.userId,
    };
    if (empty) {
      if (existing) await prisma.inventoryReorderPolicy.delete({ where: { id: existing.id } });
    } else if (existing) {
      await prisma.inventoryReorderPolicy.update({ where: { id: existing.id }, data });
    } else {
      await prisma.inventoryReorderPolicy.create({ data: { ...scope, ...data } });
    }
    const target = itemId ? "InventoryItem" : "InventoryReorderPolicy";
    await audit(formData, actor, "INVENTORY_LEVELS_SAVED", target, itemId ?? categoryId ?? actor.organizationId, empty ? "Cleared stock levels." : "Saved stock levels.", { ...values, alertsOn, locationId });
    refresh();
    return { status: "success", message: empty ? "Levels cleared: the next level up applies." : "Stock levels saved." };
  } catch (error) {
    return fail(error, "The stock levels could not be saved.");
  }
}
