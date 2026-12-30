import "server-only";

import { editableProcess, type AppraisalConfig } from "@/src/modules/approvals/lib/editable-policies";
import { readLiveConfig } from "@/src/modules/approvals/services/policy-versions";
import { resolveEarlierRoute } from "@/src/modules/governance/services/earlier-route";

export const APPRAISAL_WORKFLOW_KEY = "appraisal";

export type ResolvedPerson = { userId: string; name: string | null; positionTitle: string | null };

/** One resolved HR / final step: a named person, or anyone with a permission. */
export type ApprovalRouteStep = { label: string; userId: string | null; name: string | null; capabilityCode: string | null };
export type ApprovalRoute = { hr: ApprovalRouteStep; final: ApprovalRouteStep };

/**
 * The supervising officer, whether or not they are away: an appraisal belongs to
 * the actual supervisor, not to cover. Null when nobody with a login is above
 * them; HR then sets one on the appraisal.
 */
export async function resolveAppraisalSupervisor(organizationId: string, employeeId: string): Promise<ResolvedPerson | null> {
  const [step] = await resolveEarlierRoute(organizationId, { employeeId, requestType: "appraisal", steps: [{ assigneeKind: "IMMEDIATE_SUPERVISOR", label: "Supervisor" }], pool: "people.manage", ignoreAway: true });
  return step?.userId ? { userId: step.userId, name: step.name, positionTitle: step.positionTitle } : null;
}

export async function readAppraisalConfig(organizationId: string): Promise<AppraisalConfig> {
  return (await readLiveConfig(organizationId, editableProcess("people:appraisal")!)) as AppraisalConfig;
}

/**
 * HR review and final approval for this employee, from Settings → Approval
 * policies. A named position resolves to its holder (with the usual cover
 * when away); a permission step stays a pool.
 */
export async function resolveApprovalRoute(organizationId: string, employeeId: string): Promise<ApprovalRoute> {
  const config = await readAppraisalConfig(organizationId);
  const steps = [config.hrReviewer, config.finalApprover];
  const routed = await resolveEarlierRoute(organizationId, { employeeId, requestType: "appraisal", steps, pool: "people.manage" });
  const resolved = routed.map((r, index): ApprovalRouteStep => ({
    label: steps[index]!.label || (index === 0 ? "HR" : "General Manager"),
    userId: r.userId, name: r.name, capabilityCode: r.userId ? null : (r.source === "FALLBACK" ? (steps[index]!.capabilityCode ?? "people.manage") : r.capabilityCode),
  }));
  return { hr: resolved[0]!, final: resolved[1]! };
}

export function parseApprovalRoute(value: unknown): ApprovalRoute | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const step = (x: unknown): ApprovalRouteStep | null => {
    if (!x || typeof x !== "object") return null;
    const s = x as Record<string, unknown>;
    const str = (y: unknown) => (typeof y === "string" && y ? y : null);
    return { label: str(s.label) ?? "", userId: str(s.userId), name: str(s.name), capabilityCode: str(s.capabilityCode) };
  };
  const hr = step(v.hr);
  const final = step(v.final);
  return hr && final ? { hr, final } : null;
}
