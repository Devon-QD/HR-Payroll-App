"use server";

/** Saving a policy on the Approvals page. Each checks the permission again before its service. */
import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getGovernanceViewer } from "@/src/modules/governance/data/access";
import { policyEditors } from "@/src/modules/governance/lib/policy-access";
import { parseSentence } from "@/src/modules/governance/lib/sentence";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { recheckOpenWorkflows } from "@/src/modules/governance/services/engine";
import * as policies from "@/src/modules/governance/services/policies";
import { refuse, type Result } from "@/src/modules/governance/services/shared";

const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Read only: who would get what. */
export async function previewPolicyChange(kind: string, value: unknown): Promise<policies.PolicyPreview> {
  const [viewer, capabilities] = await Promise.all([getGovernanceViewer(), requireAuthenticatedCapabilities()]), sentence = parseSentence(value);
  const none = { text: "", people: [], refusal: null, waiting: 0 };
  if (!viewer.canView && !capabilities.canAny(...policyEditors(text(kind)))) return { ...none, error: "You don't have access to see approval policies. Ask an administrator if you need it." };
  if (!sentence) return { ...none, error: "Finish each step first: who, and what they do." };
  return policies.previewPolicy(viewer.organizationId, text(kind), sentence);
}

export async function savePolicyChange(input: { kind: string; sentence: unknown; seen: string; note: string }): Promise<Result> {
  const gate = await requireActor(...policyEditors(text(input.kind)));
  if (!gate.ok) return refuse(gate.message);
  const sentence = parseSentence(input.sentence);
  if (!sentence) return refuse("Finish each step first: who, and what they do.");
  const actor = { userId: gate.actor.userId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() };
  const result = await policies.savePolicy(actor, { kind: text(input.kind), sentence, seen: text(input.seen, 5000), note: text(input.note, 500) || null });
  if (result.ok) {
    await recheckOpenWorkflows({ organizationId: actor.organizationId, reason: "An approval policy changed." });
    revalidatePath("/settings/approvals", "layout");
    revalidatePath("/governance", "layout");
  }
  return result;
}

/** Back to the policy. Refused when that would leave someone with nobody to act for them. */
export async function endException(input: { id: string; kind: policies.ExceptionRule["kind"] }): Promise<Result> {
  const gate = await requireActor(input.kind === "WORKFLOW" ? "governance.workflow.publish" : "governance.manage");
  if (!gate.ok) return refuse(gate.message);
  const actor = { userId: gate.actor.userId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() };
  const result = await policies.endPolicyException(actor, { id: text(input.id), kind: input.kind });
  if (result.ok) {
    await recheckOpenWorkflows({ organizationId: actor.organizationId, reason: "An approval exception ended." });
    revalidatePath("/settings/approvals", "layout");
    revalidatePath("/governance", "layout");
  }
  return result;
}
