"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { APP_TIME_ZONE, todayIsoDate } from "@/src/lib/today";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { giveOut, TAKE_BACK_STATUSES, takeBack, undoHandout, type HandoutActor, type StockWrite, type TakeBackStatus } from "@/src/modules/assets/services/handout";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { refreshExits } from "@/src/modules/hr/services/refresh-exits";
import { INVENTORY_DENIED, requireStockActor } from "@/src/modules/inventory/data/inventory-access";
import { fail, FormError, text, type InventoryFormState } from "@/src/modules/inventory/lib/form-state";
import type { InventoryPermission } from "@/src/modules/inventory/lib/permissions";
import { unionWithin, type Within } from "@/src/modules/inventory/lib/stock-registers";
import { prepareMovement } from "@/src/modules/inventory/services/movement-form";
import { tellIssued } from "@/src/modules/inventory/services/requests";

const SIGN_IN: InventoryFormState = { status: "error", message: "Sign in again to continue." };

/** The signed-in person with their asset access when they may give equipment out. What they may do with stock is checked per ticket. */
async function counterActor(formData: FormData): Promise<HandoutActor | null> {
  if (!(await isFeatureEnabled("assets"))) return null;
  // The full session check first, including the must-change-password gate.
  const gate = await requireActor();
  const organizationId = await getSessionOrganizationId();
  if (!gate.ok || !organizationId) return null;
  const assets = await getAssetAccess();
  return { organizationId, userId: gate.actor.userId, audit: await getAuditRequestMetadata(formData), assets: assets?.can("assign") ? assets : null };
}

async function stockWithin(...permissions: InventoryPermission[]): Promise<{ within: Within } | null> {
  let found: { within: Within } | null = null;
  for (const permission of permissions) {
    const gate = await requireStockActor(permission);
    if (gate.ok) found = { within: found ? unionWithin(found.within, gate.within) : gate.within };
  }
  return found;
}

const hasLines = (formData: FormData) => {
  const raw = formData.get("lines");
  return typeof raw === "string" && raw !== "" && raw !== "[]";
};
/** Custody is kept by day, as everywhere else in Assets. */
const today = () => new Date(`${todayIsoDate()}T00:00:00.000Z`);
const andList = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

async function refresh(organizationId: string, assets: { id: string; employeeId: string | null }[]) {
  for (const asset of assets) {
    await refreshExits(organizationId, { assetId: asset.id, employeeIds: [asset.employeeId] });
    revalidatePath(`/assets/${asset.id}`);
    if (asset.employeeId) revalidatePath(`/people/employees/${asset.employeeId}/assets`);
  }
  revalidatePath("/assets", "layout");
}

/** Equipment, supplies and a staff request on one ticket: all of it, or none. */
export async function giveOutTicket(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const by = await counterActor(formData);
  if (!by) return SIGN_IN;
  try {
    const assetIds = [...new Set(formData.getAll("assetId").map(String).filter(Boolean))];
    const requestId = text(formData, "requestId", 40);
    const employeeId = text(formData, "employeeId", 40);
    const formKey = text(formData, "formKey", 80);
    if (!formKey) throw new FormError("Something went wrong. Refresh the page and try again.");
    let stock: StockWrite | null = null;
    if (hasLines(formData) || requestId) {
      const may = await stockWithin("inventory.issue");
      if (!may) return { status: "error", message: INVENTORY_DENIED };
      // Staff requests can hold any item, so they stay with whoever issues all stock.
      if (requestId && may.within !== null) return { status: "error", message: INVENTORY_DENIED };
      if (hasLines(formData)) stock = await prepareMovement(formData, "issue", { userId: by.userId, organizationId: by.organizationId, within: may.within });
    }
    const due = text(formData, "dueBack", 10);
    if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(`${due}T00:00:00Z`)))) throw new FormError("Choose the day it is due back.");
    if (due && due < todayIsoDate()) throw new FormError("The day it is due back can't be in the past.");

    const done = await giveOut(by, { formKey, assetIds, employeeId, at: today(), dueBack: due ? new Date(`${due}T00:00:00.000Z`) : null, notes: text(formData, "notes", 1000), stock, requestId });
    if (done.request && requestId) await tellIssued({ organizationId: by.organizationId, userId: by.userId }, requestId, done.request);
    await refresh(by.organizationId, assetIds.map((id) => ({ id, employeeId })));
    const what = andList([...done.assetNumbers, ...done.movements.map((m) => m.number)]);
    return {
      status: "success",
      message: done.replayed ? `Already recorded: ${what}.` : `${done.assetNumbers.length ? "Given out" : "Issued"}: ${what}.`,
      redirectTo: done.movements.length ? `/assets/inventory/movements/${done.movements.at(-1)!.id}` : `/assets/${assetIds[0]}`,
    };
  } catch (error) {
    return fail(error, "The ticket could not be saved. Nothing was given out. Try again.");
  }
}

/** Equipment and unused supplies back over the counter: all of it, or none. */
export async function takeBackTicket(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const by = await counterActor(formData);
  if (!by) return SIGN_IN;
  try {
    const assets = [...new Set(formData.getAll("assetId").map(String).filter(Boolean))].map((id) => {
      const status = String(formData.get(`status:${id}`) ?? "AVAILABLE");
      if (!(TAKE_BACK_STATUSES as readonly string[]).includes(status)) throw new FormError("Choose what happens to each piece of equipment.");
      return { id, status: status as TakeBackStatus };
    });
    let stock: StockWrite | null = null;
    if (hasLines(formData)) {
      const may = await stockWithin("inventory.issue", "inventory.receive");
      if (!may) return { status: "error", message: INVENTORY_DENIED };
      stock = await prepareMovement(formData, "return", { userId: by.userId, organizationId: by.organizationId, within: may.within });
    }
    const done = await takeBack(by, { assets, at: today(), notes: text(formData, "notes", 1000), toLocationId: text(formData, "equipmentLocationId", 40), stock });
    await refresh(by.organizationId, done.assets);
    const checks = done.assets.filter((a) => a.toCheck).map((a) => a.assetNumber);
    return {
      status: "success",
      message: `Taken back: ${andList([...done.assets.map((a) => a.assetNumber), ...(done.movement ? [done.movement.number] : [])])}.${checks.length ? ` ${andList(checks)} must be checked before going out again.` : ""}`,
      redirectTo: done.movement ? `/assets/inventory/movements/${done.movement.transactionId}` : `/assets/${done.assets[0].id}`,
    };
  } catch (error) {
    return fail(error, "It could not be saved. Nothing was taken back. Try again.");
  }
}

/**
 * Undo a whole ticket. Whoever gave it out can, the same day; after that, or
 * for someone else's ticket, it needs the permission to correct stock.
 */
export async function undoTicket(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const by = await counterActor(formData);
  if (!by) return SIGN_IN;
  try {
    const id = text(formData, "handoutId", 40);
    const ticket = id
      ? await prisma.assetHandout.findFirst({
          where: { id, organizationId: by.organizationId },
          select: { id: true, createdByUserId: true, createdAt: true, _count: { select: { transactions: true } } },
        })
      : null;
    if (!ticket) throw new FormError("We couldn't find this ticket. Refresh the page.");
    const day = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(date);
    const ownToday = ticket.createdByUserId === by.userId && day(ticket.createdAt) === day(new Date());
    const correct = await stockWithin("inventory.adjust");
    if (!ownToday && correct?.within !== null) return { status: "error", message: "Only the person who gave it out can undo it, on the same day. Take it back instead." };
    if (ticket._count.transactions > 0 && correct?.within !== null && !(await stockWithin("inventory.issue"))) return { status: "error", message: INVENTORY_DENIED };
    const done = await undoHandout(by, ticket.id);
    await refresh(by.organizationId, done.assets);
    return { status: "success", message: "Undone. Everything on the ticket is back." };
  } catch (error) {
    return fail(error, "It could not be undone. Try again.");
  }
}
