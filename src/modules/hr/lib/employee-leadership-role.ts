/**
 * Leadership band for employee header coloring.
 * Prefer position-title keywords; fall back to reporting hierarchy.
 */

export type EmployeeLeadershipRole =
  | "GENERAL_MANAGER"
  | "MANAGER"
  | "SUPERVISOR"
  | "WORKER";

export type EmployeeLeadershipRoleInput = {
  positionTitle: string | null | undefined;
  reportsToPositionId: string | null | undefined;
  directReportCount: number;
};

export function employeeLeadershipRoleLabel(
  role: EmployeeLeadershipRole,
): string {
  switch (role) {
    case "GENERAL_MANAGER":
      return "General manager";
    case "MANAGER":
      return "Manager";
    case "SUPERVISOR":
      return "Supervisor";
    case "WORKER":
      return "Regular worker";
  }
}

/** Header badge text — prefer job title over generic role labels. */
export function employeeHeaderBadgeLabel(
  role: EmployeeLeadershipRole,
  positionTitle: string | null | undefined,
): string {
  const title = positionTitle?.trim();
  if (title) {
    return title;
  }

  if (role === "WORKER") {
    return "No position";
  }

  return employeeLeadershipRoleLabel(role);
}

/**
 * Former role-tinted header washes (amber / primary / sky / emerald).
 * Identity chrome stays neutral like `/me` — kept as a no-op so callers compile.
 */
export function employeeLeadershipAccentClass(
  _role: EmployeeLeadershipRole,
): string {
  return "";
}

/**
 * Role/title chip beside the identity name — neutral outline only.
 * Prefer `Badge variant="outline"`; this class is intentionally empty.
 */
export function employeeLeadershipBadgeClass(
  _role: EmployeeLeadershipRole,
): string {
  return "";
}

export function resolveEmployeeLeadershipRole(
  input: EmployeeLeadershipRoleInput,
): EmployeeLeadershipRole {
  const title = (input.positionTitle ?? "").trim().toLowerCase();
  const directReports = Math.max(0, input.directReportCount);

  if (
    /general\s*manager|\bg\.?\s*m\.?\b|chief executive|\bceo\b|managing director/.test(
      title,
    )
  ) {
    return "GENERAL_MANAGER";
  }

  if (/\bmanager\b/.test(title)) {
    return "MANAGER";
  }

  if (/\bsupervisor\b|\bteam\s*lead(er)?\b/.test(title)) {
    return "SUPERVISOR";
  }

  if (!input.reportsToPositionId && directReports > 0) {
    return "GENERAL_MANAGER";
  }

  if (directReports >= 3) {
    return "MANAGER";
  }

  if (directReports > 0) {
    return "SUPERVISOR";
  }

  return "WORKER";
}
