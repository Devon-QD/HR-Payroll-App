/**
 * Who's Out visibility (owner decision, 10 Dec 2026): who can see whose leave
 * on the calendar. One organisation setting, a few modes, two extra switches.
 *
 * In every mode:
 *  - people always see their own leave, and leave they are covering;
 *  - HR (leave.manage) and holders of leave.view_all see everyone;
 *  - limited entries show only a name and dates: no leave type, cover or
 *    approver, so sick leave reads as "Leave".
 *
 * "Below" means the org chart: positions that report to the viewer's
 * position, all levels down. Nobody sees upward through this.
 */

export const LEAVE_CALENDAR_VISIBILITY_SETTING_CODE = "leave.calendar_visibility";

export const LEAVE_CALENDAR_VISIBILITY_MODES = ["reporting_line", "open", "department"] as const;
export type LeaveCalendarVisibilityMode = (typeof LEAVE_CALENDAR_VISIBILITY_MODES)[number];

export type LeaveCalendarVisibility = {
  mode: LeaveCalendarVisibilityMode;
  /** Managers see other managers at their level (same "reports to"). */
  managersSeePeers: boolean;
  /** Everyone sees who is out today (names and dates only). */
  everyoneSeesOutToday: boolean;
  /** False until HR saves the setting: the calendar then works as before. */
  saved: boolean;
};

export const LEAVE_CALENDAR_VISIBILITY_LABELS: Record<
  LeaveCalendarVisibilityMode,
  { label: string; description: string }
> = {
  reporting_line: {
    label: "Reporting line",
    description:
      "Staff see their own leave. Managers see everyone below them in the reporting line, all levels down, never above.",
  },
  open: {
    label: "Open: who's out",
    description:
      "Everyone sees everyone's leave, as names and dates only. Managers also see full details for the people below them.",
  },
  department: {
    label: "Department",
    description:
      "Staff see their own department. Managers see their department and everyone below them in the reporting line.",
  },
};

export function isLeaveCalendarVisibilityMode(value: unknown): value is LeaveCalendarVisibilityMode {
  return (
    typeof value === "string" &&
    (LEAVE_CALENDAR_VISIBILITY_MODES as readonly string[]).includes(value)
  );
}

/** The stored setting, or the default (Department, not yet saved). */
export function parseLeaveCalendarVisibility(raw: unknown): LeaveCalendarVisibility {
  if (!raw || typeof raw !== "object") {
    return { mode: "department", managersSeePeers: false, everyoneSeesOutToday: false, saved: false };
  }
  const value = raw as Record<string, unknown>;
  return {
    mode: isLeaveCalendarVisibilityMode(value.mode) ? value.mode : "department",
    managersSeePeers: value.managersSeePeers === true,
    everyoneSeesOutToday: value.everyoneSeesOutToday === true,
    saved: true,
  };
}

export type VisibilityEmployee = {
  id: string;
  departmentId: string | null;
  /** Current position (assignment first, then the record's position). */
  positionId: string | null;
};

export type VisibilityPosition = { id: string; reportsToPositionId: string | null };

export type CalendarVisibilityDecision =
  | { everyone: true }
  | {
      everyone: false;
      /** Employees whose leave the viewer sees in full. */
      full: ReadonlySet<string>;
      /** Everyone else shows as names and dates only. */
      limitedAll: boolean;
      /** Everyone else on leave today shows as names and dates only. */
      limitedToday: boolean;
      /** The viewer has people below them. */
      isManager: boolean;
    };

/** Every position below the given ones, all levels down (cycle-safe). */
export function positionsBelow(
  roots: readonly string[],
  positions: readonly VisibilityPosition[],
): Set<string> {
  const children = new Map<string, string[]>();
  for (const position of positions) {
    if (!position.reportsToPositionId) continue;
    const list = children.get(position.reportsToPositionId) ?? [];
    list.push(position.id);
    children.set(position.reportsToPositionId, list);
  }
  const below = new Set<string>();
  const rootSet = new Set(roots);
  const queue = [...roots];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const child of children.get(id) ?? []) {
      if (below.has(child) || rootSet.has(child)) continue;
      below.add(child);
      queue.push(child);
    }
  }
  return below;
}

export function decideCalendarVisibility(input: {
  settings: LeaveCalendarVisibility;
  /** leave.manage or leave.view_all. */
  seesEverything: boolean;
  /** Before the setting is saved, approvers and directory viewers see everyone (as before). */
  legacySeesEverything: boolean;
  viewer: { employeeId: string | null; departmentId: string | null; positionId: string | null };
  employees: readonly VisibilityEmployee[];
  positions: readonly VisibilityPosition[];
}): CalendarVisibilityDecision {
  const { settings, viewer } = input;
  if (input.seesEverything) return { everyone: true };
  if (!settings.saved && input.legacySeesEverything) return { everyone: true };

  const full = new Set<string>();
  if (viewer.employeeId) full.add(viewer.employeeId);

  const below = viewer.positionId ? positionsBelow([viewer.positionId], input.positions) : new Set<string>();
  let isManager = false;
  for (const employee of input.employees) {
    if (employee.positionId && below.has(employee.positionId) && employee.id !== viewer.employeeId) {
      full.add(employee.id);
      isManager = true;
    }
  }

  if (settings.managersSeePeers && isManager && viewer.positionId) {
    const mine = input.positions.find((p) => p.id === viewer.positionId);
    const parent = mine?.reportsToPositionId ?? null;
    if (parent) {
      const managesSomeone = new Set(
        input.positions.map((p) => p.reportsToPositionId).filter((id): id is string => Boolean(id)),
      );
      const peerPositions = new Set(
        input.positions
          .filter((p) => p.reportsToPositionId === parent && p.id !== viewer.positionId && managesSomeone.has(p.id))
          .map((p) => p.id),
      );
      for (const employee of input.employees) {
        if (employee.positionId && peerPositions.has(employee.positionId)) full.add(employee.id);
      }
    }
  }

  if (settings.mode === "department" && viewer.departmentId) {
    for (const employee of input.employees) {
      if (employee.departmentId === viewer.departmentId) full.add(employee.id);
    }
  }

  return {
    everyone: false,
    full,
    limitedAll: settings.mode === "open",
    limitedToday: settings.everyoneSeesOutToday,
    isManager,
  };
}

/** How one leave entry shows to the viewer: in full, as name and dates, or not at all. */
export function entryVisibility(
  decision: CalendarVisibilityDecision,
  entry: { employeeId: string; coverEmployeeId: string | null; startDate: string; endDate: string },
  viewerEmployeeId: string | null,
  today: string,
): "full" | "limited" | "hidden" {
  if (decision.everyone) return "full";
  if (decision.full.has(entry.employeeId)) return "full";
  if (viewerEmployeeId && entry.coverEmployeeId === viewerEmployeeId) return "full";
  if (decision.limitedAll) return "limited";
  if (decision.limitedToday && entry.startDate <= today && entry.endDate >= today) return "limited";
  return "hidden";
}

/** Whether a person counts on the team cover panels for this viewer. */
export function memberVisible(decision: CalendarVisibilityDecision, employeeId: string): boolean {
  return decision.everyone || decision.limitedAll || decision.full.has(employeeId);
}
