"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { editableProcess, parseConfig, type EditableProcess } from "@/src/modules/approvals/lib/editable-policies";
import { activateVersion, discardDraft, saveDraft } from "@/src/modules/approvals/services/policy-versions";
import { simulateRoute, type Simulation } from "@/src/modules/approvals/services/simulate-route";
import { APPROVAL_POLICIES_VIEW } from "@/src/config/settings-nav.config";

export type PolicyFormState = { status: "idle" | "error" | "success"; message: string; errors?: string[] };

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function editor(processKey: string) {
  const process = editableProcess(processKey);
  if (!process) return { ok: false as const, message: "This process can't be edited here yet." };
  const actor = await requireActor(...process.editPermissions);
  if (!actor.ok) return { ok: false as const, message: "You don't have permission to change this route." };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  return { ok: true as const, process, actor: actor.actor, organizationId };
}

function refresh(process: EditableProcess) {
  revalidatePath("/settings/approvals");
  revalidatePath(`/settings/approvals/${process.key.replace(":", "-")}`);
}

export async function savePolicyDraft(_previous: PolicyFormState, formData: FormData): Promise<PolicyFormState> {
  const who = await editor(text(formData, "processKey"));
  if (!who.ok) return { status: "error", message: who.message };
  let raw: unknown;
  try {
    raw = JSON.parse(text(formData, "config"));
  } catch {
    return { status: "error", message: "This approval route couldn't be read. Refresh the page and try again." };
  }
  const config = parseConfig(who.process, raw);
  if (!config) return { status: "error", message: "The route is not complete." };
  const result = await saveDraft({
    organizationId: who.organizationId,
    process: who.process,
    config,
    note: text(formData, "changeNote").slice(0, 500),
    userId: who.actor.userId,
    meta: await getAuditRequestMetadata(formData),
  });
  refresh(who.process);
  return result.ok ? { status: "success", message: result.message } : { status: "error", message: result.message };
}

export async function discardPolicyDraft(_previous: PolicyFormState, formData: FormData): Promise<PolicyFormState> {
  const who = await editor(text(formData, "processKey"));
  if (!who.ok) return { status: "error", message: who.message };
  const result = await discardDraft({
    organizationId: who.organizationId,
    process: who.process,
    versionId: text(formData, "versionId"),
    userId: who.actor.userId,
    meta: await getAuditRequestMetadata(formData),
  });
  refresh(who.process);
  return result.ok ? { status: "success", message: result.message } : { status: "error", message: result.message };
}

/** Activate now, or schedule for a date (`when` = "now" or an ISO date). */
export async function activatePolicyVersion(_previous: PolicyFormState, formData: FormData): Promise<PolicyFormState> {
  const who = await editor(text(formData, "processKey"));
  if (!who.ok) return { status: "error", message: who.message };
  const when = text(formData, "when");
  let effectiveFrom: Date | null = null;
  if (when && when !== "now") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(when)) return { status: "error", message: "Enter a valid date." };
    effectiveFrom = new Date(`${when}T00:00:00.000Z`);
    if (effectiveFrom.getTime() <= Date.now()) return { status: "error", message: "Choose a date after today, or activate now." };
  }
  const result = await activateVersion({
    organizationId: who.organizationId,
    process: who.process,
    versionId: text(formData, "versionId"),
    effectiveFrom,
    userId: who.actor.userId,
    meta: await getAuditRequestMetadata(formData),
  });
  refresh(who.process);
  return result.ok ? { status: "success", message: result.message } : { status: "error", message: result.message, errors: result.errors };
}

/** Who each step would go to for one employee today (nothing is saved). */
export async function simulatePolicyRoute(processKey: string, configJson: string, employeeId: string): Promise<Simulation> {
  const process = editableProcess(processKey);
  if (!process) return { ok: false, message: "Unknown process." };
  const actor = await requireActor(...APPROVAL_POLICIES_VIEW, ...process.editPermissions);
  if (!actor.ok) return { ok: false, message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  let raw: unknown;
  try {
    raw = JSON.parse(configJson);
  } catch {
    return { ok: false, message: "This approval route couldn't be read. Refresh the page and try again." };
  }
  const config = parseConfig(process, raw);
  if (!config) return { ok: false, message: "Finish the route first." };
  return simulateRoute({ organizationId, process, config, employeeId });
}
