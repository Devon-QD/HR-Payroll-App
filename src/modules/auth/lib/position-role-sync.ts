import { canSyncPositionRoleCode } from "@/src/modules/auth/lib/position-system-roles";

export const SUPERVISOR_ROLE_CODE = "SUPERVISOR";

export type PositionRoleSyncPlan = {
  /** Role codes that should have an ACTIVE POSITION-sourced grant. */
  desiredCodes: string[];
};

/**
 * Pure planner for which Role.codes position sync should keep.
 * SYSTEM_ADMINISTRATOR and other non-allowlisted codes never appear.
 */
export function planPositionRoleSync(input: {
  systemRoleCode: string | null | undefined;
  hasDirectReports: boolean;
}): PositionRoleSyncPlan {
  const raw = input.systemRoleCode?.trim() || null;
  const desired = new Set<string>();

  const isApprover =
    input.hasDirectReports ||
    raw === "LEAVE_APPROVER" ||
    raw === SUPERVISOR_ROLE_CODE;

  if (isApprover) {
    // Role catalogue §2.4: Supervisor / Team Lead replaces Leave Approver.
    desired.add(SUPERVISOR_ROLE_CODE);
    // Kept only while the legacy role is still active: the sync looks roles
    // up with isActive = true, so once Leave Approver is retired on the
    // Replace old roles screen it drops out and its position grants end.
    desired.add("LEAVE_APPROVER");
  }

  if (
    raw &&
    raw !== "LEAVE_APPROVER" &&
    raw !== SUPERVISOR_ROLE_CODE &&
    canSyncPositionRoleCode(raw)
  ) {
    desired.add(raw);
  }

  return { desiredCodes: [...desired] };
}

/**
 * Which POSITION-sourced role IDs should be revoked given the keep set.
 */
export function positionRoleIdsToRevoke(input: {
  activePositionRoleIds: string[];
  keepRoleIds: string[];
}): string[] {
  const keep = new Set(input.keepRoleIds);
  return input.activePositionRoleIds.filter((id) => !keep.has(id));
}
