export type LeaveRequestMode = "self" | "onBehalf";

/** Capability that gates requesting leave for another employee. */
export const LEAVE_ON_BEHALF_PERMISSION = "leave.manage" as const;

/**
 * A supervisor may also apply for the people who report to them directly
 * (owner's leave workflow, audit H5). `leave.approve` alone does not open
 * anyone else's leave: the target must be a direct report.
 */
export const LEAVE_ON_BEHALF_TEAM_PERMISSION = "leave.approve" as const;

export const LEAVE_ON_BEHALF_GATE = [
  LEAVE_ON_BEHALF_PERMISSION,
  LEAVE_ON_BEHALF_TEAM_PERMISSION,
] as const;

export type LeaveOnBehalfScope =
  | { kind: "all" }
  | { kind: "team"; employeeIds: readonly string[] }
  | { kind: "none" };

export const LEAVE_ON_BEHALF_OUT_OF_TEAM_MESSAGE =
  "You can request leave only for people who report to you directly. Ask HR to enter leave for anyone else.";

/** HR: anyone. A supervisor with direct reports: those reports. Otherwise nobody. */
export function resolveLeaveOnBehalfScope(input: {
  canManageLeave: boolean;
  canApproveLeave: boolean;
  directReportEmployeeIds: readonly string[];
}): LeaveOnBehalfScope {
  if (input.canManageLeave) {
    return { kind: "all" };
  }

  if (input.canApproveLeave && input.directReportEmployeeIds.length > 0) {
    return { kind: "team", employeeIds: input.directReportEmployeeIds };
  }

  return { kind: "none" };
}

export function isLeaveOnBehalfTargetAllowed(
  scope: LeaveOnBehalfScope,
  employeeId: string,
): boolean {
  if (scope.kind === "all") {
    return true;
  }

  return scope.kind === "team" && scope.employeeIds.includes(employeeId);
}

export function isLeaveRequestMode(value: string): value is LeaveRequestMode {
  return value === "self" || value === "onBehalf";
}

export function canRequestLeaveOnBehalf(
  can: (permission: string) => boolean,
): boolean {
  return can(LEAVE_ON_BEHALF_PERMISSION);
}

/**
 * Resolves which employee a leave request is for.
 * Self flow always uses the actor's linked employee; on-behalf requires a
 * distinct target and never silently defaults to the actor.
 */
export function resolveLeaveRequestTargetEmployeeId(options: {
  mode: LeaveRequestMode;
  actorEmployeeId: string | null;
  submittedEmployeeId: string | null;
}): { ok: true; employeeId: string } | { ok: false; message: string } {
  if (options.mode === "self") {
    if (!options.actorEmployeeId) {
      return {
        ok: false,
        message: "Your user account is not linked to an employee record.",
      };
    }

    return { ok: true, employeeId: options.actorEmployeeId };
  }

  const submitted = options.submittedEmployeeId?.trim() ?? "";

  if (!submitted) {
    return {
      ok: false,
      message: "Select the employee this leave request is for.",
    };
  }

  if (
    options.actorEmployeeId &&
    submitted === options.actorEmployeeId
  ) {
    return {
      ok: false,
      message:
        "Use My leave to request leave for yourself. This form is for requesting on behalf of another employee.",
    };
  }

  return { ok: true, employeeId: submitted };
}
