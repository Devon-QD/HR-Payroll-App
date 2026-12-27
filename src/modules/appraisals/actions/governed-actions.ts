"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import type { AppraisalFormState } from "@/src/modules/appraisals/actions/appraisal-actions";
import { loadAppraisalAccess } from "@/src/modules/appraisals/data/get-appraisals";
import { obj } from "@/src/modules/appraisals/services/appraisal-work";
import { makeAppeal, saveDraft, withdrawAppeal } from "@/src/modules/appraisals/services/governed-appraisals";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { decideTask } from "@/src/modules/governance/services/engine";
import { deliverSoon } from "@/src/modules/governance/services/outbox";

const fail = (message: string, fieldErrors?: Record<string, string>): AppraisalFormState => ({ status: "error", message, fieldErrors });
const text = (f: FormData, k: string, max = 4000) => { const v = f.get(k); return typeof v === "string" ? v.trim().slice(0, max) : ""; };
const GONE = "This appraisal is not available to you.";

function parsed(f: FormData, key: string): unknown {
  const raw = f.get(key);
  if (typeof raw !== "string" || !raw) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}

function refresh(appraisalId: string) {
  for (const path of ["/appraisals", "/me/appraisals", `/appraisals/${appraisalId}`, "/governance/exceptions"]) revalidatePath(path);
}

/** Only what the forms send. The stage's own service decides what counts and checks it. */
function workOf(f: FormData): Record<string, unknown> {
  const words = ["comment", "supervisorComments", "developmentPlan", "nextPeriodGoals", "queryResponse", "queryReason", "response", "typedName", "employeeComments", "followUpTitle", "followUpOn"];
  return { ...Object.fromEntries(words.map((k) => [k, text(f, k)])), agreed: f.get("agreed") === "on" || f.get("agreed") === "true", ratings: obj(parsed(f, "ratings")), finals: parsed(f, "finals") };
}

async function session() {
  const gate = await requireActor();
  if (!gate.ok) return { ok: false as const, message: gate.message };
  const organizationId = await requireSessionOrganizationId();
  return { ok: true as const, capabilities: gate.actor, organizationId };
}

/** Save a draft, finish, or send back the viewer's stage. The engine checks again that it is theirs. */
export async function workOnAppraisal(_previous: AppraisalFormState, form: FormData): Promise<AppraisalFormState> {
  const who = await session();
  if (!who.ok) return fail(who.message);
  const appraisalId = text(form, "appraisalId", 40), taskId = text(form, "taskId", 40), intent = text(form, "intent", 10);
  const access = await loadAppraisalAccess(appraisalId, who.capabilities);
  if (!access?.row.governed) return fail(GONE);
  // The task has to belong to this appraisal, or to an appeal of it.
  const task = await prisma.workflowTask.findFirst({ where: { id: taskId, instance: { organizationId: who.organizationId, subjectId: { in: [appraisalId, ...access.appealIds] } } }, select: { id: true } });
  if (!task) return fail("This stage is no longer waiting for you. Reload the page.");

  if (intent === "save") {
    const saved = await saveDraft({ userId: who.capabilities.userId, organizationId: who.organizationId, permissions: who.capabilities.permissions }, { appraisalId, taskId, work: workOf(form), expected: text(form, "updatedAt", 40) || null });
    if (!saved.ok) return fail(saved.message, saved.fields);
    refresh(appraisalId);
    return { status: "success", message: saved.message, updatedAt: saved.updatedAt };
  }
  const decision = intent === "back" ? "SEND_BACK" as const : intent === "reject" ? "REJECT" as const : intent === "return" ? "RETURN" as const : "COMPLETE" as const;
  const result = await decideTask({ taskId, organizationId: who.organizationId, actorUserId: who.capabilities.userId, decision, toStageKey: text(form, "toStageKey", 80) || null, comment: text(form, "note", 2000) || null, work: workOf(form), audit: await getAuditRequestMetadata() });
  if (!result.ok) return fail(result.message, result.fields);
  await deliverSoon(who.organizationId);
  refresh(appraisalId);
  return { status: "success", message: result.message };
}

export async function appealAppraisal(_previous: AppraisalFormState, form: FormData): Promise<AppraisalFormState> {
  const who = await session();
  if (!who.ok) return fail(who.message);
  const appraisalId = text(form, "appraisalId", 40);
  const result = await makeAppeal({ userId: who.capabilities.userId, organizationId: who.organizationId, employeeId: who.capabilities.employeeId, audit: await getAuditRequestMetadata() }, { appraisalId, reason: text(form, "reason") });
  if (!result.ok) return fail(result.message, { reason: result.message });
  await deliverSoon(who.organizationId);
  refresh(appraisalId);
  return { status: "success", message: result.message };
}

export async function withdrawAppraisalAppeal(_previous: AppraisalFormState, form: FormData): Promise<AppraisalFormState> {
  const who = await session();
  if (!who.ok) return fail(who.message);
  const result = await withdrawAppeal({ userId: who.capabilities.userId, organizationId: who.organizationId, employeeId: who.capabilities.employeeId, audit: await getAuditRequestMetadata() }, text(form, "appealId", 40));
  if (!result.ok) return fail(result.message);
  await deliverSoon(who.organizationId);
  refresh(result.appraisalId);
  return { status: "success", message: result.message };
}

/** The supervisor or HR marks a follow-up done. */
export async function finishFollowUp(_previous: AppraisalFormState, form: FormData): Promise<AppraisalFormState> {
  const who = await session();
  if (!who.ok) return fail(who.message);
  const appraisalId = text(form, "appraisalId", 40), note = text(form, "doneNote", 1000);
  const access = await loadAppraisalAccess(appraisalId, who.capabilities);
  if (!access?.row.governed) return fail(GONE);
  const row = await prisma.appraisalFollowUp.findFirst({ where: { id: text(form, "followUpId", 40), appraisalId }, select: { id: true, ownerUserId: true, title: true } });
  if (!row) return fail("We couldn't find this follow-up. Reload the page.");
  if (!access.roles.includes("hr") && (access.roles.includes("employee") || row.ownerUserId !== who.capabilities.userId)) return fail("Only the person it is with, or HR, can mark it done.");
  if (note.length < 3) return fail("Write what came of it.", { doneNote: "Write what came of it." });
  const done = await prisma.appraisalFollowUp.updateMany({ where: { id: row.id, doneAt: null }, data: { doneAt: new Date(), doneByUserId: who.capabilities.userId, doneNote: note } });
  if (done.count !== 1) return fail("This follow-up was already marked done.");
  refresh(appraisalId);
  return { status: "success", message: "Follow-up marked done." };
}
