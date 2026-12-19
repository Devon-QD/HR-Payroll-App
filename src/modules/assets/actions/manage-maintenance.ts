"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import { isMaintenanceKind } from "@/src/modules/assets/lib/maintenance";
import * as svc from "@/src/modules/assets/services/maintenance";

export type MaintenanceFormState = { status: "idle" | "success" | "error"; message: string; field?: string };

class Bad extends Error {
  constructor(message: string, readonly field?: string) {
    super(message);
  }
}

const text = (fd: FormData, name: string, max = 200) => {
  const v = fd.get(name);
  if (typeof v !== "string" || !v.trim()) return null;
  if (v.trim().length > max) throw new Bad(`Keep it under ${max} characters.`, name);
  return v.trim();
};
const required = (fd: FormData, name: string, label: string, max = 200) => {
  const v = text(fd, name, max);
  if (!v) throw new Bad(`Enter ${label}.`, name);
  return v;
};
const date = (fd: FormData, name: string, label: string) => {
  const v = required(fd, name, label, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new Bad(`Choose ${label}.`, name);
  return v;
};
const money = (fd: FormData, name: string) => {
  const v = text(fd, name, 20)?.replace(/,/g, "");
  if (!v) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Bad("Enter a cost of zero or more.", name);
  return Math.round(n * 100) / 100;
};

/** Edit access on the asset (scoped), the same as editing its details. */
async function actorFor(formData: FormData, assetId: string | null) {
  if (!(await isFeatureEnabled("assets")) || !assetId) return null;
  const gate = await requireAssetActor("edit");
  if (!gate.ok) return null;
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) return null;
  const inScope = await prisma.asset.count({ where: { AND: [{ id: assetId, organizationId }, gate.access.where("edit")] } });
  if (inScope !== 1) return null;
  return { organizationId, userId: gate.actor.userId, audit: await getAuditRequestMetadata(formData) };
}

const DENIED: MaintenanceFormState = { status: "error", message: "You don't have access to change this asset. Ask an administrator if you need it." };

function done(result: svc.MaintenanceResult, assetId: string): MaintenanceFormState {
  if (result.ok) {
    revalidatePath(`/assets/${assetId}`);
    revalidatePath("/assets/overview");
  }
  return { status: result.ok ? "success" : "error", message: result.message };
}

function failed(error: unknown, fallback: string): MaintenanceFormState {
  if (error instanceof Bad) return { status: "error", message: error.message, field: error.field };
  console.error(error);
  return { status: "error", message: fallback };
}

function visitInput(fd: FormData) {
  const kind = fd.get("kind");
  if (!isMaintenanceKind(kind)) throw new Bad("Choose what kind of work it was.", "kind");
  return {
    kind,
    title: required(fd, "title", "what was done", 160),
    performedOn: date(fd, "performedOn", "the date it was done"),
    cost: money(fd, "cost"),
    supplierName: text(fd, "supplierName", 160),
    reference: text(fd, "reference", 120),
    notes: text(fd, "notes", 2000),
  };
}

function scheduleInput(fd: FormData) {
  const every = Number(fd.get("everyMonths"));
  if (!Number.isInteger(every) || every < 1 || every > 120) throw new Bad("Choose how often, 1 to 120 months.", "everyMonths");
  return { title: required(fd, "title", "a name", 160), everyMonths: every, nextDueOn: date(fd, "nextDueOn", "when it is next due"), isActive: fd.has("isActive") ? fd.getAll("isActive").includes("on") : undefined };
}

async function assetOfVisit(id: string) {
  return (await prisma.assetMaintenance.findUnique({ where: { id }, select: { assetId: true } }))?.assetId ?? null;
}
async function assetOfSchedule(id: string) {
  return (await prisma.assetMaintenanceSchedule.findUnique({ where: { id }, select: { assetId: true } }))?.assetId ?? null;
}

export async function recordMaintenance(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const assetId = String(fd.get("assetId") ?? "");
  const actor = await actorFor(fd, assetId);
  if (!actor) return DENIED;
  try {
    return done(await svc.recordVisit(actor, assetId, { ...visitInput(fd), scheduleId: text(fd, "scheduleId", 40) }), assetId);
  } catch (e) {
    return failed(e, "It could not be recorded. Try again.");
  }
}

export async function updateMaintenance(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const id = String(fd.get("id") ?? "");
  const assetId = await assetOfVisit(id);
  const actor = await actorFor(fd, assetId);
  if (!actor || !assetId) return DENIED;
  try {
    return done(await svc.editVisit(actor, id, visitInput(fd)), assetId);
  } catch (e) {
    return failed(e, "It could not be saved. Try again.");
  }
}

export async function deleteMaintenance(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const id = String(fd.get("id") ?? "");
  const assetId = await assetOfVisit(id);
  const actor = await actorFor(fd, assetId);
  if (!actor || !assetId) return DENIED;
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { status: "error", message: deletion.message };
  try {
    return done(await svc.deleteVisit(actor, id), assetId);
  } catch (e) {
    return failed(e, "It could not be deleted. Try again.");
  }
}

export async function addMaintenanceSchedule(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const assetId = String(fd.get("assetId") ?? "");
  const actor = await actorFor(fd, assetId);
  if (!actor) return DENIED;
  try {
    return done(await svc.addSchedule(actor, assetId, scheduleInput(fd)), assetId);
  } catch (e) {
    return failed(e, "The schedule could not be added. Try again.");
  }
}

export async function updateMaintenanceSchedule(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const id = String(fd.get("id") ?? "");
  const assetId = await assetOfSchedule(id);
  const actor = await actorFor(fd, assetId);
  if (!actor || !assetId) return DENIED;
  try {
    return done(await svc.editSchedule(actor, id, scheduleInput(fd)), assetId);
  } catch (e) {
    return failed(e, "The schedule could not be saved. Try again.");
  }
}

export async function deleteMaintenanceSchedule(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const id = String(fd.get("id") ?? "");
  const assetId = await assetOfSchedule(id);
  const actor = await actorFor(fd, assetId);
  if (!actor || !assetId) return DENIED;
  try {
    return done(await svc.deleteSchedule(actor, id), assetId);
  } catch (e) {
    return failed(e, "The schedule could not be deleted. Try again.");
  }
}
