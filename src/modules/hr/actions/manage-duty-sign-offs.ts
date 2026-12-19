"use server";

import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { dutyViewer } from "@/src/modules/hr/lib/duty-access";
import { isoDate, MAX_OTHER_LEAVE_DAYS } from "@/src/modules/hr/lib/duty-sign-off";
import { cancelDuty, confirmDuty, dropRecall, openEarlyReturn, recallFromLeave, recordPaperDuty, removeDuty, reopenDuty, reportNotBack, saveDutySettings, settleDuty, signDuty, startForm, type DutyActor, type DutyResult } from "@/src/modules/hr/services/duty-sign-offs";

const text = (value: unknown, max = 1000) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const SIGN_IN: DutyResult = { ok: false, message: "Sign in again." };

/** Who is asking, with HR's rights for this kind of form. The service decides what they may do. */
async function actorFor(kind: string): Promise<DutyActor | null> {
  await assertSession();
  const who = await getUserCapabilities();
  return who && { ...dutyViewer(who, kind), organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() };
}

async function actorForForm(id: string): Promise<DutyActor | null> {
  const actor = await actorFor("LEAVE");
  if (!actor) return null;
  const row = await prisma.dutySignOff.findFirst({ where: { id, organizationId: actor.organizationId }, select: { kind: true } });
  return row && row.kind !== "LEAVE" ? actorFor(row.kind) : actor;
}

function refresh() {
  revalidatePath("/me/duty/[id]", "page");
  revalidatePath("/people/leave/duty");
  revalidatePath("/people/leave/calendar");
  revalidatePath("/people/leave/[id]", "page");
  revalidatePath("/people/employees/[id]/contracts/[contractId]", "page");
  revalidatePath("/notifications");
}

async function run<I extends { id: string }>(input: I, work: (actor: DutyActor) => Promise<DutyResult>): Promise<DutyResult> {
  const actor = await actorForForm(text(input?.id, 60));
  if (!actor) return SIGN_IN;
  const result = await work(actor);
  if (result.ok) refresh();
  return result;
}

export type DutyStep = "SIGN" | "CONFIRM" | "PAPER" | "SETTLE";
const STEPS = { SIGN: signDuty, CONFIRM: confirmDuty, PAPER: recordPaperDuty, SETTLE: settleDuty };

/** Signing, confirming, a paper form, or HR settling it: all take a day and a note. */
export async function saveDutyStep(input: { id: string; step: DutyStep; day: string; note: string }): Promise<DutyResult> {
  if (!Object.hasOwn(STEPS, String(input?.step))) return { ok: false, message: "Choose what to do." };
  return run(input, (actor) => STEPS[input.step](actor, { id: text(input.id, 60), day: isoDate(input.day), note: text(input.note) }));
}

export async function sayNotBack(input: { id: string; note: string }): Promise<DutyResult> {
  return run(input, (actor) => reportNotBack(actor, { id: text(input.id, 60), note: text(input.note) }));
}

export async function cancelDutyForm(input: { id: string; reason: string }): Promise<DutyResult> {
  return run(input, (actor) => cancelDuty(actor, { id: text(input.id, 60), reason: text(input.reason) }));
}

export async function reopenDutyForm(input: { id: string; reason: string }): Promise<DutyResult> {
  return run(input, (actor) => reopenDuty(actor, { id: text(input.id, 60), reason: text(input.reason) }));
}

export async function deleteDutyForm(input: { id: string; reason: string }): Promise<DutyResult> {
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { ok: false, message: deletion.message };
  return run(input, (actor) => removeDuty(actor, { id: text(input.id, 60), reason: text(input.reason) }));
}

export async function callBackToWork(input: { leaveRequestId: string; day: string; reason: string }): Promise<DutyResult> {
  const actor = await actorFor("LEAVE");
  if (!actor) return SIGN_IN;
  const result = await recallFromLeave(actor, { leaveRequestId: text(input?.leaveRequestId, 60), day: isoDate(input?.day), reason: text(input?.reason) });
  if (result.ok) refresh();
  return result;
}

export async function withdrawCallBack(input: { id: string }): Promise<DutyResult> {
  return run(input, (actor) => dropRecall(actor, { id: text(input.id, 60) }));
}

/** HR starts a form the rules did not start. */
export async function startDutyForm(input: { leaveRequestId?: string; contractId?: string }): Promise<DutyResult & { id?: string }> {
  const leaveRequestId = text(input?.leaveRequestId, 60), contractId = text(input?.contractId, 60);
  if (!leaveRequestId === !contractId) return { ok: false, message: "Choose what the form is for." };
  const actor = await actorFor(leaveRequestId ? "LEAVE" : "CONTRACT");
  if (!actor) return SIGN_IN;
  const result = await startForm(actor, leaveRequestId ? { leaveRequestId } : { contractId });
  if (result.ok) refresh();
  return result;
}

export async function startEarlyReturn(leaveRequestId: string): Promise<DutyResult & { id?: string }> {
  const actor = await actorFor("LEAVE");
  if (!actor) return SIGN_IN;
  const result = await openEarlyReturn(actor, text(leaveRequestId, 60));
  if (result.ok) refresh();
  return result;
}

export async function saveDutyRules(input: { on: boolean; vacation: boolean; otherLeaveDays: number; contracts: boolean; popup: boolean }): Promise<DutyResult> {
  const actor = await actorFor("LEAVE");
  const who = await getUserCapabilities();
  if (!actor || !who) return SIGN_IN;
  if (!who.can("leave.manage")) return { ok: false, message: "Only someone who manages leave can change this." };
  const days = Number(input?.otherLeaveDays);
  if (!Number.isInteger(days) || days < 0 || days > MAX_OTHER_LEAVE_DAYS) return { ok: false, message: `Enter a whole number of days, from 0 to ${MAX_OTHER_LEAVE_DAYS}.` };
  const result = await saveDutySettings(actor, { on: input.on === true, vacation: input.vacation === true, otherLeaveDays: days, contracts: input.contracts === true, popup: input.popup === true });
  if (result.ok) refresh();
  return result;
}
