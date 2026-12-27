"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { Line } from "@/src/modules/governance/lib/change-set";
import * as sets from "@/src/modules/governance/services/change-sets";
import type { Actor, Result } from "@/src/modules/governance/services/shared";

const text = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : "");
const line = (v: Line): Line => ({ positionId: text(v?.positionId), reportsToPositionId: text(v?.reportsToPositionId) || null });

async function run<T>(work: (actor: Actor) => Promise<Result<T>>): Promise<Result<T>> {
  const gate = await requireActor("people.manage");
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await work({ userId: gate.actor.userId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() });
  revalidatePath("/people/structure");
  revalidatePath("/governance", "layout");
  return result;
}

export async function saveChangeDraft(input: sets.DraftInput) {
  return run((actor) => sets.saveChangeSet(actor, { id: text(input.id) || null, seen: text(input.seen) || null, title: text(input.title, 120), reason: text(input.reason, 1000), effectiveOn: day(input.effectiveOn), lines: (Array.isArray(input.lines) ? input.lines : []).map(line) }));
}
export async function addLinesToDraft(input: { id: string | null; lines: Line[]; title: string }) {
  return run((actor) => sets.addToChangeSet(actor, { id: text(input.id) || null, lines: (Array.isArray(input.lines) ? input.lines : []).map(line), title: text(input.title, 120) }));
}
export async function copyChange(id: string) {
  return run((actor) => sets.copyChangeSet(actor, text(id)));
}
export async function submitChange(input: { id: string; seen: string }) {
  return run((actor) => sets.submitChangeSet(actor, { id: text(input.id), seen: text(input.seen) }));
}
export async function decideChange(input: { id: string; approve: boolean; note: string; seen: string }) {
  return run((actor) => sets.decideChangeSet(actor, { id: text(input.id), approve: input.approve === true, note: text(input.note, 1000), seen: text(input.seen) }));
}
export async function cancelChange(input: { id: string; reason: string }) {
  return run((actor) => sets.cancelChangeSet(actor, { id: text(input.id), reason: text(input.reason, 1000) }));
}
