"use server";

import { prisma } from "@/lib/prisma";
import { cleanRows, listKey, pickByName, readAmount, type ListCheck, type ListRow, type ListSaved } from "@/src/lib/list-grid";
import { createItem } from "@/src/modules/inventory/actions/manage-items";
import { requireInventoryActor } from "@/src/modules/inventory/data/inventory-access";
import { getItemFormOptions } from "@/src/modules/inventory/data/get-inventory";
import { ITEM_LIST_COLUMNS } from "@/src/modules/inventory/lib/item-list";
import { supplierIdFor } from "@/src/modules/inventory/services/supplier-link";

type Line = { problems: string[]; form: Record<string, string>; supplier: string };

/** Checks each line against the same rules as adding one item. */
async function checkLines(organizationId: string, rows: readonly ListRow[]): Promise<Line[]> {
  const [options, existing, receive, levels] = await Promise.all([
    getItemFormOptions(organizationId),
    prisma.inventoryItem.findMany({ where: { organizationId, status: "ACTIVE" }, select: { name: true, sku: true, categoryId: true, barcode: true } }),
    requireInventoryActor("inventory.receive"),
    requireInventoryActor("inventory.thresholds.manage"),
  ]);
  const main = options.locations.find((l) => l.isDefault) ?? (options.locations.length === 1 ? options.locations[0] : undefined);
  const here = new Map(existing.map((item) => [`${item.categoryId}:${listKey(item.name)}`, item.sku]));
  const barcodes = new Map(existing.flatMap((item) => (item.barcode ? [[item.barcode, item.name] as const] : [])));
  const seen = new Map<string, number>();
  const seenBarcodes = new Map<string, number>();

  return rows.map((row, index) => {
    const problems: string[] = [];
    const get = (key: string) => (row[key] ?? "").trim();
    const name = get("name");
    if (!name) problems.push("Give the item a name.");
    if (name.length > 160) problems.push("The name is too long.");
    const pick = <T extends { id: string; label: string; name?: string }>(typed: string, choices: readonly T[], what: string) => {
      const found = pickByName(choices, typed, what);
      if (!found.ok) problems.push(found.message);
      return found.ok ? found.option : null;
    };
    const category = get("category") ? pick(get("category"), options.categories, "category") : null;
    if (!get("category")) problems.push("Choose a category.");
    const typedUnit = listKey(get("unit"));
    const unit = options.units.find((u) => [listKey(u.name), listKey(u.code), `${listKey(u.name)}s`, `${listKey(u.name)}es`].includes(typedUnit));
    if (!typedUnit) problems.push("Say what it is counted in.");
    else if (!unit) problems.push(`There is no unit called "${get("unit")}".`);

    const quantity = (key: string, label: string) => {
      const raw = get(key).replace(/,/g, "");
      if (!raw) return "";
      if (!/^\d{1,9}(\.\d{1,3})?$/.test(raw)) {
        problems.push(`${label}: "${get(key)}" is not a number.`);
        return "";
      }
      if (unit && !unit.allowsFraction && !Number.isInteger(Number(raw))) problems.push(`${label}: ${unit.name} is counted in whole units.`);
      return raw;
    };
    const openingQuantity = quantity("openingQuantity", "In stock now");
    const reorderAt = quantity("reorderAt", "Reorder at");
    const cost = get("openingUnitCost") ? readAmount(get("openingUnitCost")) : "";
    if (cost === null) problems.push(`"${get("openingUnitCost")}" is not an amount.`);
    if (reorderAt && !levels.ok) problems.push("You may not set stock levels. Leave Reorder at blank.");
    let where: { id: string } | null | undefined = null;
    if (Number(openingQuantity) > 0) {
      if (!receive.ok) problems.push("You may not add stock. Leave In stock now blank.");
      where = get("location") ? pick(get("location"), options.locations, "place that holds stock") : main;
      if (!where && !get("location")) problems.push("Say where the stock is.");
    }
    if (category) {
      const chain = options.categoryChains[category.id] ?? [category.id];
      const needed = options.fields.find((f) => f.required && (!f.categoryId || chain.includes(f.categoryId)));
      if (needed) problems.push(`${category.label} needs ${needed.label}. Add it with New item.`);
      const key = `${category.id}:${listKey(name)}`;
      if (name && here.has(key)) problems.push(`${name} is already in this category (${here.get(key)}).`);
      const earlier = seen.get(key);
      if (name && earlier !== undefined) problems.push(`The same item as line ${earlier + 1}.`);
      else seen.set(key, index);
    }
    const barcode = get("barcode");
    if (barcode) {
      if (barcodes.has(barcode)) problems.push(`That barcode is on ${barcodes.get(barcode)}.`);
      const earlier = seenBarcodes.get(barcode);
      if (earlier !== undefined) problems.push(`The same barcode as line ${earlier + 1}.`);
      else seenBarcodes.set(barcode, index);
    }
    return {
      problems,
      supplier: get("supplier"),
      form: {
        name,
        categoryId: category?.id ?? "",
        baseUnitId: unit?.id ?? "",
        brand: get("brand"),
        model: get("model"),
        barcode,
        reorderAt,
        ...(where ? { openingQuantity, openingLocationId: where.id, openingUnitCost: cost ?? "" } : {}),
      },
    };
  });
}

async function open(rows: unknown) {
  const actor = await requireInventoryActor("inventory.items.manage");
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const clean = cleanRows(ITEM_LIST_COLUMNS, rows);
  return clean ? { ok: true as const, organizationId: actor.organizationId, rows: clean } : { ok: false as const, message: "The list could not be read. Refresh the page and try again." };
}

export async function checkItems(rows: ListRow[]): Promise<ListCheck> {
  const list = await open(rows);
  if (!list.ok) return list;
  const lines = await checkLines(list.organizationId, list.rows);
  return { ok: true, ready: lines.filter((l) => l.problems.length === 0).length, problems: Object.fromEntries(lines.flatMap((l, i) => (l.problems.length ? [[i, l.problems]] : []))) };
}

/** Adds each line as its own item, through the same action as New item. One that fails stays on the list. */
export async function saveItems(rows: ListRow[], key: string): Promise<ListSaved> {
  const list = await open(rows);
  if (!list.ok) return list;
  if (typeof key !== "string" || !/^[0-9a-f-]{36}$/.test(key)) return { ok: false, message: "The list could not be read. Refresh the page and try again." };
  const problems: Record<number, string[]> = {};
  let added = 0;
  for (const [index, line] of (await checkLines(list.organizationId, list.rows)).entries()) {
    if (line.problems.length > 0) {
      problems[index] = line.problems;
      continue;
    }
    const form = new FormData();
    for (const [name, value] of Object.entries(line.form)) if (value) form.set(name, value);
    if (line.supplier) form.set("supplierId", (await prisma.$transaction((tx) => supplierIdFor(tx, list.organizationId, line.supplier))) ?? "");
    form.set("formKey", `${key}:${index}`);
    const result = await createItem({ status: "idle", message: "" }, form);
    if (result.status === "success") added += 1;
    else problems[index] = [result.message ?? "It could not be added."];
  }
  const message = `${added} ${added === 1 ? "item" : "items"} added.`;
  return added === 0 ? { ok: false, message: Object.values(problems)[0]?.[0] ?? "Nothing was added." } : { ok: true, message, problems };
}
