"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { compareAppraisals, prepareAppraisals, switchAppraisals } from "@/src/modules/appraisals/services/appraisal-activation";
import { compareWithToday, prepareFromToday, switchEngine, type Comparison } from "@/src/modules/governance/services/activation";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";

async function publisher(): Promise<{ ok: true; actor: Actor } | { ok: false; message: string }> {
  const gate = await requireActor("governance.workflow.publish");
  if (!gate.ok) return refuse(gate.message);
  return { ok: true, actor: { userId: gate.actor.userId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() } };
}

export async function prepareWorkflows(): Promise<Result> {
  const gate = await publisher();
  if (!gate.ok) return gate;
  const result = await prepareFromToday(gate.actor);
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

export async function compareRoutesNow(): Promise<{ ok: true; comparison: Comparison } | { ok: false; message: string }> {
  const gate = await publisher();
  if (!gate.ok) return gate;
  return { ok: true, comparison: await compareWithToday(gate.actor.organizationId) };
}

export async function prepareAppraisalWorkflow(): Promise<Result> {
  const gate = await publisher();
  if (!gate.ok) return gate;
  const result = await prepareAppraisals(gate.actor);
  if (result.ok) revalidatePath("/governance", "layout");
  return result;
}

export async function compareAppraisalsNow(): Promise<{ ok: true; comparison: Comparison } | { ok: false; message: string }> {
  const gate = await publisher();
  if (!gate.ok) return gate;
  return { ok: true, comparison: await compareAppraisals(gate.actor.organizationId) };
}

/** Changes where every new appraisal runs, so it also needs a fresh two-step check. */
export async function switchAppraisalEngine(input: { to: "GOVERNANCE" | "EARLIER"; acceptDifferences: boolean; reason: string }): Promise<Result> {
  const gate = await publisher();
  if (!gate.ok) return gate;
  const fresh = await requireRecentMfa({ next: "/settings/approvals?tab=advanced" });
  if (!fresh.ok) return refuse(fresh.message);
  if (input?.to !== "GOVERNANCE" && input?.to !== "EARLIER") return refuse("Choose which process to use.");
  const result = await switchAppraisals(gate.actor, { to: input.to, acceptDifferences: input.acceptDifferences === true, reason: typeof input.reason === "string" ? input.reason : "" });
  if (result.ok) { revalidatePath("/governance", "layout"); revalidatePath("/appraisals", "layout"); }
  return result;
}

/** Changes the route every new leave request takes, so it also needs a fresh two-step check. */
export async function switchLeaveEngine(input: { to: "GOVERNANCE" | "AUTHORITATIVE"; acceptDifferences: boolean; reason: string }): Promise<Result> {
  const gate = await publisher();
  if (!gate.ok) return gate;
  const fresh = await requireRecentMfa({ next: "/settings/approvals?tab=advanced" });
  if (!fresh.ok) return refuse(fresh.message);
  if (input?.to !== "GOVERNANCE" && input?.to !== "AUTHORITATIVE") return refuse("Choose which process to use.");
  const result = await switchEngine(gate.actor, { to: input.to, acceptDifferences: input.acceptDifferences === true, reason: typeof input.reason === "string" ? input.reason : "" });
  if (result.ok) { revalidatePath("/governance", "layout"); revalidatePath("/people/leave", "layout"); }
  return result;
}
