"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireInventoryActor } from "@/src/modules/inventory/data/inventory-access";
import { fail, FormError, required, text, type InventoryFormState } from "@/src/modules/inventory/lib/form-state";
import { parseKitLines, type KitLine } from "@/src/modules/inventory/lib/starter-kit";

function readLines(formData: FormData): KitLine[] {
  let raw: unknown = null;
  try {
    raw = JSON.parse(String(formData.get("lines") ?? ""));
  } catch {
    // Said below.
  }
  const lines = parseKitLines(raw);
  if (!lines) throw new FormError("Give every line a number above zero. Equipment goes up to 20 of a kind.", "lines");
  if (lines.length === 0) throw new FormError("Add at least one thing to the kit.", "lines");
  return lines;
}

export async function saveStarterKit(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await requireInventoryActor("inventory.items.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const { organizationId, userId } = actor;
  try {
    const id = text(formData, "id");
    const name = required(formData, "name", "a name", 80);
    const lines = readLines(formData);
    const ids = (kind: KitLine["kind"]) => lines.filter((line) => line.kind === kind).map((line) => line.id);
    const [items, categories, taken, before] = await Promise.all([
      prisma.inventoryItem.count({ where: { organizationId, status: "ACTIVE", id: { in: ids("item") } } }),
      prisma.assetCategoryDefinition.count({ where: { organizationId, isActive: true, id: { in: ids("asset") } } }),
      prisma.inventoryStarterKit.findFirst({ where: { organizationId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) }, select: { id: true } }),
      id ? prisma.inventoryStarterKit.findFirst({ where: { id, organizationId }, select: { name: true, lines: true } }) : null,
    ]);
    if (id && !before) return { status: "error", message: "We couldn't find this kit. It may have been deleted. Refresh the page." };
    if (taken) throw new FormError("There is already a kit with this name.", "name");
    if (items !== ids("item").length || categories !== ids("asset").length) throw new FormError("Something in this kit is no longer used. Refresh the page and choose again.", "lines");
    const audit = await getAuditRequestMetadata(formData);
    await prisma.$transaction(async (tx) => {
      const saved = id
        ? await tx.inventoryStarterKit.update({ where: { id }, data: { name, lines }, select: { id: true } })
        : await tx.inventoryStarterKit.create({ data: { organizationId, name, lines, createdByUserId: userId }, select: { id: true } });
      await recordAuditEvent(tx, {
        userId,
        organizationId,
        moduleKey: "assets",
        action: id ? "INVENTORY_KIT_UPDATED" : "INVENTORY_KIT_CREATED",
        entityType: "InventoryStarterKit",
        entityId: saved.id,
        description: `${id ? "Changed" : "Added"} the starter kit ${name}.`,
        ...(before ? { oldValues: { name: before.name, lines: before.lines } } : {}),
        newValues: { name, lines },
        ...audit,
      });
    });
    revalidatePath("/assets/inventory", "layout");
    return { status: "success", message: id ? "Kit saved." : `Added ${name}.` };
  } catch (error) {
    return fail(error, "The kit could not be saved.");
  }
}

export async function deleteStarterKit(_prev: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await requireInventoryActor("inventory.items.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const deletion = await assertRecordDeletionAllowed(actor.organizationId);
  if (!deletion.ok) return { status: "error", message: deletion.message };
  try {
    const id = required(formData, "id", "a kit");
    const kit = await prisma.inventoryStarterKit.findFirst({ where: { id, organizationId: actor.organizationId }, select: { name: true, lines: true } });
    if (!kit) return { status: "error", message: "We couldn't find this kit. It may have been deleted. Refresh the page." };
    const audit = await getAuditRequestMetadata(formData);
    await prisma.$transaction(async (tx) => {
      await tx.inventoryStarterKit.delete({ where: { id } });
      await recordAuditEvent(tx, {
        userId: actor.userId,
        organizationId: actor.organizationId,
        moduleKey: "assets",
        action: "INVENTORY_KIT_DELETED",
        entityType: "InventoryStarterKit",
        entityId: id,
        description: `Deleted the starter kit ${kit.name}.`,
        oldValues: { name: kit.name, lines: kit.lines },
        ...audit,
      });
    });
    revalidatePath("/assets/inventory", "layout");
    return { status: "success", message: `Deleted ${kit.name}.` };
  } catch (error) {
    return fail(error, "The kit could not be deleted.");
  }
}
