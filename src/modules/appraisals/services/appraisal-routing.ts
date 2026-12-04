import "server-only";

import { editableProcess, type AppraisalConfig, type RouteStep } from "@/src/modules/approvals/lib/editable-policies";
import { readLiveConfig } from "@/src/modules/approvals/services/policy-versions";
import { loadRoutingDirectory } from "@/src/modules/workflow/data/load-routing-directory";
import { resolveRoute } from "@/src/modules/workflow/lib/route-resolver";
import { assigneeKindToRule } from "@/src/modules/workflow/leave/leave-definitions";
import type { RoutingDirectory, WorkflowDefinitionStepSpec } from "@/src/modules/workflow/lib/engine-types";

export const APPRAISAL_WORKFLOW_KEY = "appraisal";

export type ResolvedPerson = { userId: string; name: string | null; positionTitle: string | null };

/** One resolved HR / final step: a named person, or anyone with a permission. */
export type ApprovalRouteStep = { label: string; userId: string | null; name: string | null; capabilityCode: string | null };
export type ApprovalRoute = { hr: ApprovalRouteStep; final: ApprovalRouteStep };

function spec(step: RouteStep, sequence: number): WorkflowDefinitionStepSpec {
  return {
    sequence,
    action: "APPROVE",
    assigneeRule: assigneeKindToRule(step.assigneeKind),
    positionId: step.assigneeKind === "POSITION" ? (step.positionId ?? null) : null,
    capabilityCode: step.assigneeKind === "CAPABILITY" ? (step.capabilityCode ?? null) : null,
    label: step.label ?? null,
    reminderAfterHours: null,
    escalateAfterHours: null,
  };
}

/**
 * Appraisals go to the actual supervisor, not to a backup or away cover:
 * the directory without delegations, absences or the subject's backup.
 */
function withoutCover(directory: RoutingDirectory): RoutingDirectory {
  return { ...directory, delegations: [], unavailableUserIds: new Set(), subjectBackupUserId: null };
}

/**
 * The supervising officer from the reporting line (the same approval path as
 * leave, without away cover). Null when nobody with a login is above them;
 * HR then sets one on the appraisal.
 */
export async function resolveAppraisalSupervisor(organizationId: string, employeeId: string): Promise<ResolvedPerson | null> {
  const directory = await loadRoutingDirectory({ organizationId, subjectEmployeeId: employeeId, workflowKey: APPRAISAL_WORKFLOW_KEY });
  if (!directory) return null;
  const route = resolveRoute([spec({ assigneeKind: "IMMEDIATE_SUPERVISOR", label: "Supervisor" }, 1)], withoutCover(directory));
  const step = route.ok ? route.steps[0] : null;
  if (!step?.assignee?.userId || step.routeSource === "HR_FALLBACK") return null;
  return { userId: step.assignee.userId, name: step.assignee.name, positionTitle: step.assignee.positionTitle };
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
  const directory = await loadRoutingDirectory({
    organizationId,
    subjectEmployeeId: employeeId,
    workflowKey: APPRAISAL_WORKFLOW_KEY,
    capabilityCodes: steps.map((s) => s.capabilityCode).filter((c): c is string => Boolean(c)),
  });
  const fallback = (step: RouteStep, label: string): ApprovalRouteStep => ({
    label: step.label || label,
    userId: null,
    name: null,
    capabilityCode: step.capabilityCode ?? "people.manage",
  });
  if (!directory) return { hr: fallback(config.hrReviewer, "HR"), final: fallback(config.finalApprover, "General Manager") };
  const resolved = steps.map((step, index) => {
    const label = step.label || (index === 0 ? "HR" : "General Manager");
    const route = resolveRoute([spec(step, index + 1)], directory);
    const r = route.ok ? route.steps[0] : null;
    if (r?.assignee?.userId) return { label, userId: r.assignee.userId, name: r.assignee.name, capabilityCode: null };
    return { label, userId: null, name: null, capabilityCode: r?.capabilityCode ?? step.capabilityCode ?? "people.manage" };
  });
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
