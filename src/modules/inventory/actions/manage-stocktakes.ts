"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { prisma } from "@/lib/prisma";
import { requireStockActor } from "@/src/modules/inventory/data/inventory-access";
import { countWithin } from "@/src/modules/inventory/data/get-stocktakes";
import type { InventoryPermission } from "@/src/modules/inventory/lib/permissions";
import { checked, fail, FormError, required, text, type InventoryFormState } from "@/src/modules/inventory/lib/form-state";
import {
  addCountLine,
  approveStocktake,
  cancelStocktake,
  refreshStaleLines,
  reopenStocktake,
  saveCounts,
  saveQuickCount,
  startStocktake,
  submitStocktake,
  type CountEntry,
} from "@/src/modules/inventory/services/stocktakes";
import { isVarianceReason } from "@/src/modules/inventory/lib/stocktakes";

async function actorFor(formData: FormData, ...permissions: InventoryPermission[]) {
  for (const permission of permissions) {
    const gate = await requireStockActor(permission);
    if (!gate.ok) continue;
    const id = String(formData.get("stocktakeId") ?? "");
    // Someone limited to their register's stock reaches only counts of that stock.
    if (gate.within && id && !(await prisma.inventoryStocktake.findFirst({ where: { id, organizationId: gate.organizationId, ...countWithin(gate.within) }, select: { id: true } }))) continue;
    return { organizationId: gate.organizationId, userId: gate.userId, within: gate.within, audit: await getAuditRequestMetadata(formData) };
  }
  return null;
}

const DENIED: InventoryFormState = { status: "error", message: "You don't have access to do that in Inventory. Ask an administrator if you need it." };
const page = (id: string) => `/assets/inventory/stocktakes/${id}`;

function refresh(id?: string) {
  revalidatePath("/assets", "layout");
  if (id) revalidatePath(page(id));
}

function readCount(raw: unknown, label = "count"): number | null {
  const value = String(raw ?? "").replace(/,/g, "").trim();
  if (!value) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new FormError(`Enter a ${label} of zero or more.`);
  const milli = Math.round(n * 1000);
  if (Math.abs(milli - n * 1000) > 1e-6) throw new FormError("Use at most three decimal places.");
  return milli;
}

export async function startCount(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await actorFor(formData, "inventory.stocktake");
  if (!actor) return DENIED;
  try {
    const title = required(formData, "title", "a name for the count", 120);
    const locationIds = formData.getAll("locationIds").filter((v): v is string => typeof v === "string" && v.length > 0);
    const categoryIds = formData.getAll("categoryIds").filter((v): v is string => typeof v === "string" && v.length > 0);
    const started = await startStocktake(actor, { title, locationIds, categoryIds, blind: checked(formData, "blind"), notes: text(formData, "notes", 1000) });
    refresh();
    return { status: "success", message: `Started ${started.number} with ${started.lines} line${started.lines === 1 ? "" : "s"}.`, redirectTo: page(started.id) };
  } catch (error) {
    return fail(error, "The count could not be started. Try again.");
  }
}

/** What is left of the things staff just take. One person saves it. */
export async function saveQuickCountSheet(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await actorFor(formData, "inventory.stocktake");
  if (!actor) return DENIED;
  try {
    let raw: unknown;
    try {
      raw = JSON.parse(String(formData.get("entries") ?? "[]"));
    } catch {
      throw new FormError("The counts could not be read. Reload the page.");
    }
    if (!Array.isArray(raw) || raw.length > 500) throw new FormError("The counts could not be read. Reload the page.");
    const entries = raw.flatMap((e: Record<string, unknown>) => {
      const left = readCount(e.left);
      return left === null ? [] : [{ itemId: String(e.itemId ?? ""), seen: Number(e.seen), left }];
    });
    const saved = await saveQuickCount(actor, { locationId: required(formData, "locationId", "the place", 40), entries });
    refresh(saved.id);
    const parts = [saved.used ? `${saved.used} used some` : null, saved.more ? `${saved.more} had more than expected` : null].filter(Boolean);
    return { status: "success", message: `Counted ${saved.counted} item${saved.counted === 1 ? "" : "s"}${parts.length ? `: ${parts.join(", ")}` : ". Nothing changed"}.` };
  } catch (error) {
    return fail(error, "The count could not be saved. Try again.");
  }
}

/** One item, counted from its panel. Whoever may correct stock counts any item; otherwise only what staff take. */
export async function countItem(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const adjuster = await actorFor(formData, "inventory.adjust");
  const actor = adjuster ?? (await actorFor(formData, "inventory.stocktake"));
  if (!actor) return DENIED;
  try {
    const left = readCount(formData.get("left"));
    if (left === null) throw new FormError("Type how many are there.", "left");
    const seen = Number(formData.get("seen"));
    if (!Number.isInteger(seen)) throw new FormError("Something went wrong. Refresh the page and try again.");
    const reason = formData.get("reason");
    const saved = await saveQuickCount(actor, {
      locationId: required(formData, "locationId", "the place", 40),
      entries: [{ itemId: required(formData, "itemId", "the item", 40), seen, left }],
      ...(adjuster ? { correct: { reason: isVarianceReason(reason) ? reason : null } } : {}),
    });
    refresh(saved.id);
    return { status: "success", message: left === seen ? `Counted: as recorded (${saved.number}).` : `Counted: stock set to ${left / 1000} (${saved.number}).` };
  } catch (error) {
    return fail(error, "The count could not be saved. Try again.");
  }
}

export async function saveCountSheet(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await actorFor(formData, "inventory.stocktake");
  if (!actor) return DENIED;
  const id = String(formData.get("stocktakeId") ?? "");
  try {
    let raw: unknown;
    try {
      raw = JSON.parse(String(formData.get("entries") ?? "[]"));
    } catch {
      throw new FormError("The counts could not be read. Reload the page.");
    }
    if (!Array.isArray(raw) || raw.length > 5000) throw new FormError("The counts could not be read. Reload the page.");
    const entries: CountEntry[] = raw.map((e: Record<string, unknown>) => ({
      lineId: String(e.lineId ?? ""),
      counted: readCount(e.counted),
      reason: typeof e.reason === "string" && e.reason ? e.reason : null,
      note: typeof e.note === "string" ? e.note : null,
    }));
    const changed = await saveCounts(actor, id, entries);
    refresh(id);
    if (formData.get("then") === "submit") {
      await submitStocktake(actor, id);
      refresh(id);
      return { status: "success", message: "Sent for approval." };
    }
    return { status: "success", message: changed ? `Saved ${changed} line${changed === 1 ? "" : "s"}.` : "Nothing new to save." };
  } catch (error) {
    return fail(error, "The counts could not be saved. Try again.");
  }
}

export async function addFoundItem(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const actor = await actorFor(formData, "inventory.stocktake");
  if (!actor) return DENIED;
  const id = String(formData.get("stocktakeId") ?? "");
  try {
    const itemId = required(formData, "itemId", "the item", 40);
    const locationId = required(formData, "locationId", "where it was found", 40);
    const counted = readCount(formData.get("counted"));
    if (counted === null) throw new FormError("Enter how many were found.", "counted");
    await addCountLine(actor, id, { itemId, locationId, batchId: text(formData, "batchId", 40), counted });
    refresh(id);
    return { status: "success", message: "Added to the count." };
  } catch (error) {
    return fail(error, "The item could not be added. Try again.");
  }
}

export async function decideCount(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const id = String(formData.get("stocktakeId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const note = text(formData, "note", 500);
  try {
    if (decision === "approve") {
      const actor = await actorFor(formData, "inventory.stocktake.approve");
      if (!actor) return DENIED;
      const result = await approveStocktake(actor, id, note);
      refresh(id);
      return { status: "success", message: result.number ? `Approved. Stock set to the count by ${result.number}.` : "Approved. Everything matched." };
    }
    if (decision === "reopen") {
      const actor = await actorFor(formData, "inventory.stocktake.approve", "inventory.stocktake");
      if (!actor) return DENIED;
      await reopenStocktake(actor, id, note);
      refresh(id);
      return { status: "success", message: "Back to counting." };
    }
    if (decision === "refresh") {
      const actor = await actorFor(formData, "inventory.stocktake.approve", "inventory.stocktake");
      if (!actor) return DENIED;
      const n = await refreshStaleLines(actor, id);
      refresh(id);
      return { status: "success", message: n ? `${n} line${n === 1 ? "" : "s"} to count again.` : "Nothing moved during the count." };
    }
    if (decision === "cancel") {
      const actor = await actorFor(formData, "inventory.stocktake", "inventory.stocktake.approve");
      if (!actor) return DENIED;
      if (!note) throw new FormError("Give the reason for cancelling.", "note");
      await cancelStocktake(actor, id, note);
      refresh(id);
      return { status: "success", message: "Count cancelled. Stock was not changed." };
    }
    return { status: "error", message: "Something went wrong. Refresh the page and try again." };
  } catch (error) {
    return fail(error, "That could not be done. Try again.");
  }
}

