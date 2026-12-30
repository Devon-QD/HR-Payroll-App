"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { maintainWhere } from "@/src/modules/assets/authz/maintain";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import { isMaintenanceKind } from "@/src/modules/assets/lib/maintenance";
import { MOST_KM, parseKm } from "@/src/modules/assets/lib/odometer";
import { isRepairResult } from "@/src/modules/assets/lib/repairs";
import { parseAssetCondition } from "@/src/modules/assets/lib/asset-enums";
import * as svc from "@/src/modules/assets/services/maintenance";
import * as repairs from "@/src/modules/assets/services/repairs";
import { refreshExits } from "@/src/modules/hr/services/refresh-exits";
import { todayIsoDate } from "@/src/lib/today";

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

const odometer = (fd: FormData, name: string, label: string) => {
  const km = parseKm(fd.get(name));
  if (km === null) throw new Bad(`Enter ${label} as a whole number of km, up to ${MOST_KM.toLocaleString("en-US")}.`, name);
  return km;
};

/** Whoever may edit the asset, or was given its repairs (scoped). Removing records needs edit. A cost is taken only from someone who may see it. */
async function actorFor(formData: FormData, assetId: string | null, remove = false) {
  if (!(await isFeatureEnabled("assets")) || !assetId) return null;
  const gate = await requireAssetActor("view");
  if (!gate.ok) return null;
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) return null;
  const inScope = await prisma.asset.count({ where: { AND: [{ id: assetId, organizationId }, remove ? gate.access.where("edit") : maintainWhere(gate.access)] } });
  if (inScope !== 1) return null;
  const seesCost = (await prisma.asset.count({ where: { AND: [{ id: assetId, organizationId }, gate.access.where("view_cost")] } })) === 1;
  return { organizationId, userId: gate.actor.userId, seesCost, audit: await getAuditRequestMetadata(formData) };
}

const DENIED: MaintenanceFormState = { status: "error", message: "You don't have access to change this asset. Ask an administrator if you need it." };

function done(result: svc.MaintenanceResult, assetId: string): MaintenanceFormState {
  if (result.ok) {
    revalidatePath(`/assets/${assetId}`);
    revalidatePath("/assets", "layout");
  }
  return { status: result.ok ? "success" : "error", message: result.message };
}

function failed(error: unknown, fallback: string): MaintenanceFormState {
  if (error instanceof Bad) return { status: "error", message: error.message, field: error.field };
  console.error(error);
  return { status: "error", message: fallback };
}

function visitInput(fd: FormData, seesCost: boolean) {
  const kind = fd.get("kind");
  if (!isMaintenanceKind(kind)) throw new Bad("Choose what kind of work it was.", "kind");
  return {
    kind,
    title: required(fd, "title", "what was done", 160),
    performedOn: date(fd, "performedOn", "the date it was done"),
    cost: seesCost ? money(fd, "cost") : undefined,
    supplierName: text(fd, "supplierName", 160),
    reference: text(fd, "reference", 120),
    notes: text(fd, "notes", 2000),
  };
}

function scheduleInput(fd: FormData) {
  const every = Number(fd.get("everyMonths"));
  if (!Number.isInteger(every) || every < 1 || every > 120) throw new Bad("Choose how often, 1 to 120 months.", "everyMonths");
  // Only a vehicle's form asks for a distance; without the fields it stays as it is.
  const everyKm = fd.has("everyKm") ? (text(fd, "everyKm", 20) ? odometer(fd, "everyKm", "how often") : null) : undefined;
  if (everyKm === 0) throw new Bad("Enter a distance above zero, or leave it empty.", "everyKm");
  const distance = typeof everyKm === "number" ? { everyKm, nextDueKm: odometer(fd, "nextDueKm", "the reading it is next due at") } : everyKm;
  return { distance, title: required(fd, "title", "a name", 160), everyMonths: every, nextDueOn: date(fd, "nextDueOn", "when it is next due"), isActive: fd.has("isActive") ? fd.getAll("isActive").includes("on") : undefined };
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
    return done(await svc.recordVisit(actor, assetId, { ...visitInput(fd, actor.seesCost), scheduleId: text(fd, "scheduleId", 40), km: text(fd, "km", 20) ? odometer(fd, "km", "the odometer") : null }), assetId);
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
    return done(await svc.editVisit(actor, id, visitInput(fd, actor.seesCost)), assetId);
  } catch (e) {
    return failed(e, "It could not be saved. Try again.");
  }
}

export async function deleteMaintenance(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const id = String(fd.get("id") ?? "");
  const assetId = await assetOfVisit(id);
  const actor = await actorFor(fd, assetId, true);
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
  const actor = await actorFor(fd, assetId, true);
  if (!actor || !assetId) return DENIED;
  try {
    return done(await svc.deleteSchedule(actor, id), assetId);
  } catch (e) {
    return failed(e, "The schedule could not be deleted. Try again.");
  }
}

const notLater = (iso: string, name: string) => {
  if (iso > todayIsoDate()) throw new Bad("The date cannot be in the future.", name);
  return iso;
};

function repairDetails(fd: FormData) {
  return { fault: required(fd, "fault", "what is wrong", 300), supplierName: text(fd, "supplierName", 160), reference: text(fd, "reference", 120), dueBackOn: text(fd, "dueBackOn", 10) ? date(fd, "dueBackOn", "when it is due back") : null };
}

async function repairAction(fd: FormData, work: (actor: svc.MaintenanceActor & { seesCost: boolean }, assetId: string) => Promise<svc.MaintenanceResult>): Promise<MaintenanceFormState> {
  const assetId = String(fd.get("assetId") ?? "");
  const actor = await actorFor(fd, assetId);
  if (!actor) return DENIED;
  try {
    const result = await work(actor, assetId);
    if (result.ok) {
      const asset = await prisma.asset.findUnique({ where: { id: assetId }, select: { assignedEmployeeId: true } });
      await refreshExits(actor.organizationId, { assetId, employeeIds: [asset?.assignedEmployeeId ?? null] });
      revalidatePath("/assets");
      revalidatePath(`/me/assets/${assetId}`);
    }
    return done(result, assetId);
  } catch (e) {
    return failed(e, "It could not be saved. Try again.");
  }
}

export async function sendAssetForRepair(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  return repairAction(fd, (actor, assetId) => repairs.sendForRepair(actor, assetId, { ...repairDetails(fd), sentOn: notLater(date(fd, "sentOn", "the day it went"), "sentOn") }));
}

export async function changeAssetRepair(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  return repairAction(fd, (actor, assetId) => repairs.changeRepair(actor, assetId, repairDetails(fd)));
}

export async function assetBackFromRepair(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  return repairAction(fd, (actor, assetId) => {
    const result = fd.get("result");
    if (!isRepairResult(result)) throw new Bad("Say if it was fixed.", "result");
    return repairs.backFromRepair(actor, assetId, {
      result,
      backOn: notLater(date(fd, "backOn", "the day it came back"), "backOn"),
      done: text(fd, "done", 160),
      cost: actor.seesCost ? money(fd, "cost") : null,
      condition: parseAssetCondition(text(fd, "condition", 20) ?? "") ?? null,
    });
  });
}

/** A vehicle's service: what the odometer read, what it cost, and after how far or how long the next is due. */
export async function recordVehicleService(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const assetId = String(fd.get("assetId") ?? "");
  const actor = await actorFor(fd, assetId);
  if (!actor) return DENIED;
  try {
    const everyKm = odometer(fd, "everyKm", "the distance to the next service");
    const everyMonths = Number(fd.get("everyMonths"));
    if (everyKm === 0) throw new Bad("Choose the distance to the next service.", "everyKm");
    if (!Number.isInteger(everyMonths) || everyMonths < 1 || everyMonths > 120) throw new Bad("Choose the longest time to the next service.", "everyMonths");
    return done(
      await svc.recordVisit(actor, assetId, {
        kind: "SERVICE",
        title: text(fd, "title", 160) ?? "Service",
        performedOn: notLater(date(fd, "performedOn", "the day it was done"), "performedOn"),
        cost: actor.seesCost ? money(fd, "cost") : undefined,
        supplierName: text(fd, "supplierName", 160),
        reference: null,
        notes: null,
        scheduleId: null,
        km: odometer(fd, "km", "the odometer"),
        next: { everyKm, everyMonths },
      }),
      assetId,
    );
  } catch (e) {
    return failed(e, "The service could not be recorded. Try again.");
  }
}

export async function recordOdometer(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const assetId = String(fd.get("assetId") ?? "");
  const actor = await actorFor(fd, assetId);
  if (!actor) return DENIED;
  try {
    return done(await svc.recordReading(actor, assetId, odometer(fd, "km", "the reading"), todayIsoDate()), assetId);
  } catch (e) {
    return failed(e, "The reading could not be saved. Try again.");
  }
}

export async function correctOdometer(_s: MaintenanceFormState, fd: FormData): Promise<MaintenanceFormState> {
  const id = String(fd.get("id") ?? "");
  const assetId = (await prisma.assetOdometerReading.findUnique({ where: { id }, select: { assetId: true } }))?.assetId ?? null;
  const actor = await actorFor(fd, assetId);
  if (!actor || !assetId) return DENIED;
  try {
    return done(await svc.correctReading(actor, id, odometer(fd, "km", "the reading")), assetId);
  } catch (e) {
    return failed(e, "The reading could not be corrected. Try again.");
  }
}
