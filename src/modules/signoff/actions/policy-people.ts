"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getSupervisors } from "@/src/modules/hr/data/get-team-documents";
import { isPolicyAdmin } from "@/src/modules/signoff/data/get-sign-off";
import { POLICY_ADMIN_PERMISSIONS } from "@/src/modules/signoff/lib/sign-off";
import * as policies from "@/src/modules/signoff/services/policy-actions";
import type { Actor, CampaignInput, Result } from "@/src/modules/signoff/services/policy-actions";

async function acting(hrOnly: boolean): Promise<{ ok: true; actor: Actor } | { ok: false; message: string }> {
  const session = await requireActor(...(hrOnly ? POLICY_ADMIN_PERMISSIONS : []));
  if (!session.ok) return { ok: false, message: session.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  const { userId, employeeId } = session.actor;
  return { ok: true, actor: { organizationId, userId, employeeId, isHr: isPolicyAdmin(session.actor), audit: await getAuditRequestMetadata() } };
}

async function run<T extends Result>(hrOnly: boolean, work: (actor: Actor) => Promise<T>): Promise<T | Result> {
  const who = await acting(hrOnly);
  if (!who.ok) return who;
  const result = await work(who.actor);
  if (result.ok) revalidatePath("/announcements", "layout");
  return result;
}

/** What arrives from a browser is checked again here. */
function cleanCampaign(input: CampaignInput): CampaignInput {
  const list = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === "string"))].slice(0, 2000) : []);
  return { name: String(input?.name ?? ""), policyIds: list(input?.policyIds), audienceKind: String(input?.audienceKind ?? ""), audienceIds: list(input?.audienceIds), dueOn: String(input?.dueOn ?? ""), renew: input?.renew === true };
}

export async function askQuestion(policyId: string, text: string) {
  return run(false, (actor) => policies.askAboutPolicy(actor, String(policyId), String(text)));
}

export async function takeBackQuestion(questionId: string) {
  return run(false, (actor) => policies.withdrawQuestion(actor, String(questionId)));
}

export async function replyToQuestion(questionId: string, text: string) {
  return run(false, (actor) => policies.answerQuestion(actor, String(questionId), String(text)));
}

export async function decideAcknowledgement(signatureId: string, confirm: boolean, note: string) {
  return run(false, async (actor) => policies.checkAcknowledgement(actor, String(signatureId), { confirm: confirm === true, note: String(note) }, await getSupervisors()));
}

export async function countCampaign(input: CampaignInput): Promise<{ ok: boolean; message: string; people?: number; toDo?: number }> {
  const who = await acting(true);
  return who.ok ? policies.previewCampaign(who.actor.organizationId, cleanCampaign(input)) : who;
}

export async function sendCampaign(input: CampaignInput, expected: number) {
  return run(true, (actor) => policies.startCampaign(actor, cleanCampaign(input), Number(expected)));
}

export async function endCampaign(id: string) {
  return run(true, (actor) => policies.closeCampaign(actor, String(id)));
}

export async function askPersonForPolicies(employeeId: string, policyIds: string[], due: string) {
  const result = await run(true, (actor) => policies.requestPolicies(actor, String(employeeId), Array.isArray(policyIds) ? policyIds.map(String).slice(0, 100) : [], String(due ?? "")));
  if (result.ok) revalidatePath(`/people/employees/${employeeId}/lifecycle`);
  return result;
}
