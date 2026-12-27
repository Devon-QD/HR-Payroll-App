"use server";

import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LEAVE_EVENT_KIND_SELECT, toLeaveEventKind } from "@/src/modules/hr/data/leave-event-access";
import { checkLeaveEventKinds, LEAVE_EVENT_LIMITS, readLeaveEventKinds, type LeaveEventKindRow } from "@/src/modules/hr/lib/leave-event";
import { missingPolicyCheck } from "@/src/modules/hr/services/policy-checks";

export type LeaveEventRulesState = { status: "idle" | "error" | "success"; message: string };

/** A refusal found inside a transaction, in plain words. */
class Refused extends Error {}

const fail = (message: string): LeaveEventRulesState => ({ status: "error", message });
const done = (message: string): LeaveEventRulesState => ({ status: "success", message });
const GONE = "We couldn't find this draft. It may have been discarded. Refresh the page.";

const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
};
const iso = (value: Date) => value.toISOString().slice(0, 10);

type Context = { userId: string; organizationId: string; metadata: Awaited<ReturnType<typeof getAuditRequestMetadata>> };

/** The permission, the transaction and the messages every action here shares. */
async function run(formData: FormData, change: (tx: Prisma.TransactionClient, ctx: Context) => Promise<{ leaveTypeId: string; message: string }>): Promise<LeaveEventRulesState> {
  const actor = await requireActor("leave.manage");
  if (!actor.ok) return fail(actor.message);
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return fail("We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more.");
  const ctx = { userId: actor.actor.userId, organizationId, metadata: await getAuditRequestMetadata(formData) };
  try {
    const { leaveTypeId, message } = await prisma.$transaction((tx) => change(tx, ctx));
    for (const path of [`/people/leave/types/${leaveTypeId}`, `/people/leave/types/${leaveTypeId}/events`, "/me/leave/new", "/people/leave/new", "/people/leave/calendar"]) revalidatePath(path);
    return done(message);
  } catch (error) {
    if (error instanceof Refused) return fail(error.message);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return fail("Someone else saved the same change first. Refresh the page and try again.");
    throw error;
  }
}

/** The version, once this leave type's rules are locked for the change. */
async function lockVersion(tx: Prisma.TransactionClient, ctx: Context, versionId: string) {
  const owner = await tx.leaveEventVersion.findFirst({ where: { id: versionId, leaveType: { organizationId: ctx.organizationId } }, select: { leaveTypeId: true } });
  if (!owner) throw new Refused(GONE);
  await lockAdvisoryXact(tx, "leave-events", owner.leaveTypeId);
  const version = await tx.leaveEventVersion.findUnique({ where: { id: versionId }, select: { id: true, leaveTypeId: true, version: true, status: true, approversSeeDetails: true, leaveType: { select: { name: true } }, kinds: { orderBy: { sortOrder: "asc" }, select: LEAVE_EVENT_KIND_SELECT } } });
  if (!version) throw new Refused(GONE);
  if (version.status !== "DRAFT") throw new Refused("This version is no longer a draft, so it can't be changed. Start a new version from it.");
  return version;
}

const audit = (tx: Prisma.TransactionClient, ctx: Context, action: "CREATE" | "UPDATE", entityId: string, description: string, newValues?: Prisma.InputJsonObject) =>
  recordAuditEvent(tx, { userId: ctx.userId, organizationId: ctx.organizationId, moduleKey: "hr", action, entityType: "LeaveEventVersion", entityId, description, ...(newValues ? { newValues } : {}), ...ctx.metadata });

const toCreate = (kinds: readonly LeaveEventKindRow[]) =>
  kinds.map(({ key, name, helpText, relationships, asksEventDate, daysAllowed, dayBasis, maxEvents, period, periodMonths, startsWithinDaysBefore, startsWithinDaysAfter, needsDocument, documentKindId, minimumServiceMonths, minimumDaysWorked, daysWorkedMonths, noticeDaysBeforeEvent, statement, paidOnceInMonths }, sortOrder) => ({
    key, name, helpText, relationships, asksEventDate, daysAllowed, dayBasis, maxEvents, period, periodMonths, startsWithinDaysBefore, startsWithinDaysAfter, needsDocument, documentKindId, minimumServiceMonths, minimumDaysWorked, daysWorkedMonths, noticeDaysBeforeEvent, statement, paidOnceInMonths, sortOrder,
  }));

/** A new draft, copied from the latest version in use. */
export async function newLeaveEventDraft(_previous: LeaveEventRulesState, formData: FormData): Promise<LeaveEventRulesState> {
  const leaveTypeId = text(formData, "leaveTypeId");
  return run(formData, async (tx, ctx) => {
    await lockAdvisoryXact(tx, "leave-events", leaveTypeId);
    const type = await tx.leaveType.findFirst({
      where: { id: leaveTypeId, organizationId: ctx.organizationId },
      select: { name: true, eventVersions: { orderBy: { version: "desc" }, select: { version: true, status: true, approversSeeDetails: true, kinds: { orderBy: { sortOrder: "asc" }, select: LEAVE_EVENT_KIND_SELECT } } } },
    });
    if (!type) throw new Refused("We couldn't find this leave type. It may have been deleted. Refresh the page.");
    if (type.eventVersions.some((version) => version.status === "DRAFT")) return { leaveTypeId, message: "There is already a draft." };
    const from = type.eventVersions.find((version) => version.status === "ACTIVATED");
    const version = (type.eventVersions[0]?.version ?? 0) + 1;
    const created = await tx.leaveEventVersion.create({
      data: { leaveTypeId, version, createdByUserId: ctx.userId, approversSeeDetails: from?.approversSeeDetails ?? false, kinds: { create: toCreate((from?.kinds ?? []).map(toLeaveEventKind)) } },
      select: { id: true },
    });
    await audit(tx, ctx, "CREATE", created.id, `Started version ${version} of the events for ${type.name}${from ? ` from version ${from.version}` : ""}.`);
    return { leaveTypeId, message: `Version ${version} started as a draft.` };
  });
}

/** Save the draft's events. Checked fully when it is activated. */
export async function saveLeaveEventDraft(_previous: LeaveEventRulesState, formData: FormData): Promise<LeaveEventRulesState> {
  const kinds = readLeaveEventKinds(text(formData, "kinds"));
  if (!kinds) return fail("The draft could not be read. Refresh the page and try again.");
  const approversSeeDetails = formData.get("approversSeeDetails") === "on";
  return run(formData, async (tx, ctx) => {
    const version = await lockVersion(tx, ctx, text(formData, "versionId"));
    // The database keeps the same limits; say it in words first.
    const problems = checkLeaveEventKinds(kinds, await tx.leaveDocumentKind.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true } }));
    if (problems.length > 0) throw new Refused(problems.join(" "));
    await tx.leaveEventKind.deleteMany({ where: { versionId: version.id } });
    await tx.leaveEventVersion.update({ where: { id: version.id }, data: { approversSeeDetails, kinds: { create: toCreate(kinds) } } });
    await audit(tx, ctx, "UPDATE", version.id, `Saved the draft events for ${version.leaveType.name}, version ${version.version}.`, { approversSeeDetails, kinds });
    return { leaveTypeId: version.leaveTypeId, message: "Draft saved." };
  });
}

/** Throw a draft away (kept as Discarded for history). */
export async function discardLeaveEventDraft(_previous: LeaveEventRulesState, formData: FormData): Promise<LeaveEventRulesState> {
  return run(formData, async (tx, ctx) => {
    const version = await lockVersion(tx, ctx, text(formData, "versionId"));
    await tx.leaveEventVersion.update({ where: { id: version.id }, data: { status: "DISCARDED" } });
    await audit(tx, ctx, "UPDATE", version.id, `Discarded the draft events for ${version.leaveType.name}, version ${version.version}.`);
    return { leaveTypeId: version.leaveTypeId, message: "Draft discarded." };
  });
}

/** Put a checked draft in force from today or later. Never edited after. */
export async function activateLeaveEventVersion(_previous: LeaveEventRulesState, formData: FormData): Promise<LeaveEventRulesState> {
  const day = text(formData, "effectiveFrom");
  const from = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00.000Z`) : null;
  const changeNote = text(formData, "changeNote") || null;
  const today = todayIsoDate();
  if (!from || Number.isNaN(from.getTime()) || iso(from) !== day) return fail("Choose the day it starts.");
  if (day < today) return fail("A version can start today or later, not in the past.");
  if (changeNote && changeNote.length > LEAVE_EVENT_LIMITS.changeNote) return fail(`Keep the note under ${LEAVE_EVENT_LIMITS.changeNote} characters.`);
  if (formData.get("reviewed") !== "on") return fail("Tick that you have checked the events, their limits and who sees the details.");
  return run(formData, async (tx, ctx) => {
    const version = await lockVersion(tx, ctx, text(formData, "versionId"));
    const kinds = version.kinds.map(toLeaveEventKind);
    const problems = checkLeaveEventKinds(kinds, await tx.leaveDocumentKind.findMany({ where: { organizationId: ctx.organizationId }, select: { id: true } }));
    if (problems.length > 0) throw new Refused(`Not ready yet: ${problems.join(" ")}`);
    const unchecked = await missingPolicyCheck(tx, { organizationId: ctx.organizationId, kind: "LEAVE_EVENTS", versionId: version.id });
    if (unchecked) throw new Refused(unchecked);
    const others = await tx.leaveEventVersion.findMany({ where: { leaveTypeId: version.leaveTypeId, status: "ACTIVATED" }, orderBy: { effectiveFrom: "desc" }, select: { version: true, effectiveFrom: true } });
    if (kinds.length === 0 && others.length === 0) throw new Refused("Add at least one event first.");
    const later = others.find((row) => row.effectiveFrom! >= from);
    if (later) throw new Refused(`Version ${later.version} already starts on ${formatDisplayDate(iso(later.effectiveFrom!))}. A new version must start after it.`);
    await tx.leaveEventVersion.update({ where: { id: version.id }, data: { status: "ACTIVATED", effectiveFrom: from, changeNote, activatedByUserId: ctx.userId, activatedAt: new Date() } });
    await audit(tx, ctx, "UPDATE", version.id, `Activated the events for ${version.leaveType.name}, version ${version.version}, from ${day}.`, { effectiveFrom: day, changeNote, approversSeeDetails: version.approversSeeDetails, kinds });
    return { leaveTypeId: version.leaveTypeId, message: day === today ? `Version ${version.version} is in force from today.` : `Version ${version.version} starts on ${formatDisplayDate(day)}.` };
  });
}
