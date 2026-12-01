/**
 * Who may act on a pending workflow step (leave approval / acknowledgement).
 *
 * No silent bypass: holding `leave.manage` (or being a system administrator)
 * does NOT by itself let someone decide another person's step.
 *
 * - `assigned` — the step names this user.
 * - `pool`     — the step is unassigned (capability pool) and the user holds
 *                the pool capability (default `leave.manage`). This is the
 *                normal HR-confirmation path, not an override.
 * - `override` — the step belongs to someone else (or a pool the user is not
 *                in) and the user holds the override capability. Allowed only
 *                with a written reason, recorded as its own AuditEvent.
 * - `none`     — not allowed.
 */

export const WORKFLOW_OVERRIDE_CAPABILITY = "leave.manage";
export const DEFAULT_POOL_CAPABILITY = "leave.manage";
export const OVERRIDE_REASON_MIN_LENGTH = 10;
export const OVERRIDE_REASON_MAX_LENGTH = 1000;

export type StepActorAuthority = "assigned" | "pool" | "override" | "none";

export function resolveStepActorAuthority(input: {
  /** User the step is assigned to; null for a capability pool. */
  assigneeUserId: string | null;
  actorUserId: string;
  actorPermissions: readonly string[];
  /** Capability that defines the pool when `assigneeUserId` is null. */
  poolCapabilityCode?: string | null;
}): StepActorAuthority {
  if (input.assigneeUserId && input.assigneeUserId === input.actorUserId) {
    return "assigned";
  }

  const pool = input.poolCapabilityCode?.trim() || DEFAULT_POOL_CAPABILITY;

  if (!input.assigneeUserId && input.actorPermissions.includes(pool)) {
    return "pool";
  }

  if (input.actorPermissions.includes(WORKFLOW_OVERRIDE_CAPABILITY)) {
    return "override";
  }

  return "none";
}

/** True when the actor may act without an override reason. */
export function isDirectStepAuthority(authority: StepActorAuthority): boolean {
  return authority === "assigned" || authority === "pool";
}

/**
 * Validates the mandatory override reason. Returns an error message, or null
 * when the reason is acceptable.
 */
export function validateOverrideReason(
  reason: string | null | undefined,
): string | null {
  const trimmed = reason?.trim() ?? "";

  if (trimmed.length < OVERRIDE_REASON_MIN_LENGTH) {
    return `Overriding another approver's step needs a reason of at least ${OVERRIDE_REASON_MIN_LENGTH} characters. It is recorded in the audit log.`;
  }

  if (trimmed.length > OVERRIDE_REASON_MAX_LENGTH) {
    return `Keep the override reason under ${OVERRIDE_REASON_MAX_LENGTH} characters.`;
  }

  return null;
}

/**
 * Pool capability for a pending step: category-pipeline CAPABILITY steps use
 * their configured capability; legacy HR-confirmation steps use leave.manage.
 */
export function poolCapabilityForStep(input: {
  stepNumber: number;
  pipelineSteps?: ReadonlyArray<{
    assigneeKind: string;
    capabilityCode?: string | null;
  }> | null;
}): string {
  const configured = input.pipelineSteps?.[input.stepNumber - 1];

  if (configured?.assigneeKind === "CAPABILITY" && configured.capabilityCode) {
    return configured.capabilityCode;
  }

  return DEFAULT_POOL_CAPABILITY;
}
