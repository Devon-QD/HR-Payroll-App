"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { mayHandleRequest, requireRequestViewer } from "@/src/modules/inventory/data/get-requests";
import { fail, FormError, text, type InventoryFormState } from "@/src/modules/inventory/lib/form-state";
import { closeRequest, createRequest, decideRequest, issueRequest, reserveForRequest, type NewRequestLine } from "@/src/modules/inventory/services/requests";

const DENIED: InventoryFormState = { status: "error", message: "You don't have access to do that. Ask an administrator if you need it." };
const page = (id: string) => `/assets/inventory/requests/${id}`;

/**
 * The signed-in person, when they hold one of the permissions (checked on the
 * server, every time). requireActor runs the full session check first,
 * including the must-change-password gate.
 */
async function actorFor(formData: FormData, ...permissions: string[]) {
  if (!(await isFeatureEnabled("assets"))) return null;
  const gate = await requireActor(...permissions);
  if (!gate.ok) return null;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const capabilities = gate.actor;
  return { actor: { organizationId, userId: capabilities.userId, audit: await getAuditRequestMetadata(formData) }, capabilities };
}

/** Whoever issues all stock, or manages the register everything on this request belongs to. */
async function handlerFor(formData: FormData) {
  const gate = await actorFor(formData);
  if (!gate) return null;
  return (await mayHandleRequest(await requireRequestViewer(), String(formData.get("requestId") ?? ""))) ? gate : null;
}

function refresh(id?: string) {
  revalidatePath("/assets/inventory", "layout");
  if (id) revalidatePath(page(id));
}

function readLines(formData: FormData): NewRequestLine[] {
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("lines") ?? "[]"));
  } catch {
    throw new FormError("The items could not be read. Reload the page.");
  }
  if (!Array.isArray(raw)) throw new FormError("The items could not be read. Reload the page.");
  return raw.map((entry) => {
    const e = entry as { itemId?: unknown; quantity?: unknown };
    const n = Number(String(e.quantity ?? "").replace(/,/g, "").trim());
    if (!Number.isFinite(n) || n <= 0) throw new FormError("Enter how many of each item, more than zero.");
    const milli = Math.round(n * 1000);
    if (Math.abs(milli - n * 1000) > 1e-6) throw new FormError("Use at most three decimal places.");
    return { itemId: String(e.itemId ?? ""), quantity: milli };
  });
}

function readDate(formData: FormData, name: string): Date | null {
  const value = text(formData, name, 10);
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new FormError("Choose a date.", name);
  return new Date(`${value}T00:00:00.000Z`);
}

/** Ask for stock, for yourself. */
export async function askForStock(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const gate = await actorFor(formData, "inventory.request");
  if (!gate) return DENIED;
  if (!gate.capabilities.employeeId) return { status: "error", message: "Your login is not linked to an employee record. Ask HR to link it." };
  try {
    const result = await createRequest(gate.actor, {
      employeeId: gate.capabilities.employeeId,
      lines: readLines(formData),
      locationId: text(formData, "locationId", 64),
      neededBy: readDate(formData, "neededBy"),
      reason: text(formData, "reason", 500),
    });
    if (!result.ok) return { status: "error", message: result.message };
    refresh(result.requestId);
    return { status: "success", message: result.message, redirectTo: page(result.requestId) };
  } catch (error) {
    return fail(error, "The request could not be sent. Try again.");
  }
}

/** Approve or decline a request that has no Workflow Studio route. */
export async function decideStockRequest(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const gate = await handlerFor(formData);
  if (!gate) return DENIED;
  const id = String(formData.get("requestId") ?? "");
  try {
    const result = await decideRequest(gate.actor, { requestId: id, approve: formData.get("decision") === "approve", note: text(formData, "note", 500) });
    refresh(id);
    return result.ok ? { status: "success", message: result.message } : { status: "error", message: result.message };
  } catch (error) {
    return fail(error, "The decision could not be saved. Try again.");
  }
}

/** Hold back what has come in since. */
export async function holdStockForRequest(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const gate = await handlerFor(formData);
  if (!gate) return DENIED;
  const id = String(formData.get("requestId") ?? "");
  try {
    const result = await reserveForRequest(gate.actor, id);
    refresh(id);
    return result.ok ? { status: "success", message: result.message } : { status: "error", message: result.message };
  } catch (error) {
    return fail(error, "The stock could not be held. Try again.");
  }
}

/** Give out what is held to the person it is for. */
export async function issueStockRequest(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const gate = await handlerFor(formData);
  if (!gate) return DENIED;
  const id = String(formData.get("requestId") ?? "");
  try {
    const result = await issueRequest(gate.actor, { requestId: id });
    refresh(id);
    return result.ok ? { status: "success", message: result.message } : { status: "error", message: result.message };
  } catch (error) {
    return fail(error, "The stock could not be issued. Try again.");
  }
}

/** Withdraw your own request, or (inventory.issue) close what is left of one. */
export async function closeStockRequest(_state: InventoryFormState, formData: FormData): Promise<InventoryFormState> {
  const mode = formData.get("mode") === "close" ? "close" : "withdraw";
  const gate = mode === "close" ? await handlerFor(formData) : await actorFor(formData);
  if (!gate) return DENIED;
  const id = String(formData.get("requestId") ?? "");
  try {
    if (mode === "withdraw") {
      const own = await prisma.inventoryRequest.count({
        where: { id, organizationId: gate.actor.organizationId, OR: [{ requestedByUserId: gate.actor.userId }, ...(gate.capabilities.employeeId ? [{ employeeId: gate.capabilities.employeeId }] : [])] },
      });
      if (own !== 1) return DENIED;
    }
    const result = await closeRequest(gate.actor, { requestId: id, mode, note: text(formData, "note", 500) });
    refresh(id);
    return result.ok ? { status: "success", message: result.message } : { status: "error", message: result.message };
  } catch (error) {
    return fail(error, "The request could not be closed. Try again.");
  }
}
