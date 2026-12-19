/**
 * Workflow engine routing — pure.
 *
 * Routing order for a REPORTING_LINE step (IMPLEMENTATION-ROADMAP §2.1):
 *   1. person override (dated, per employee)
 *   2. position chain (assignment reports-to override, else the position's
 *      reports-to; walk upward past vacant / unusable / governance seats)
 *   3. department head (the subject position's head-of-department seat)
 *   4. HR pool (capability holders, default `leave.manage`)
 *
 * Then a dated DELEGATION, or a standing ALTERNATE when the chosen person is
 * away, replaces the assignee (one hop; recorded on the step).
 *
 * Never routes to: the subject themself (no self-approval) or a Board member
 * (`workforceCategory = BOARD`, payroll-only) or a governance seat.
 *
 * With no person overrides, delegations or Board members in management
 * seats, the result is identical to the legacy leave resolver
 * (`resolveEmployeeSupervisor` / `resolveLeaveCategoryPipelineAssignees`);
 * the shadow comparison checks exactly that.
 */

import type {
  DirectoryCandidate,
  DirectoryDelegation,
  DirectorySeat,
  ResolvedAssignee,
  ResolvedRouteStep,
  RouteResolution,
  RoutingDirectory,
  WorkflowDefinitionStepSpec,
  WorkflowRouteSource,
} from "@/src/modules/workflow/lib/engine-types";

export const BOARD_WORKFORCE_CATEGORY = "BOARD";
const GOVERNANCE_CHART_GROUP = "GOVERNANCE";
const MAX_HOPS = 50;

export function isBoardWorkforce(category: string | null | undefined): boolean {
  return category === BOARD_WORKFORCE_CATEGORY;
}

function dayStart(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Dated window check on whole UTC days (inclusive). */
export function isWithinDates(
  asOf: Date,
  from: Date,
  to: Date | null,
): boolean {
  const day = dayStart(asOf);
  if (day < dayStart(from)) return false;
  if (to && day > dayStart(to)) return false;
  return true;
}

function appliesToWorkflow(
  entryKey: string | null,
  workflowKey: string,
): boolean {
  return entryKey == null || entryKey === workflowKey;
}

/** Legacy rule (leave-authority-holder): ACTIVE (or unknown) + linked active user. */
function isLegacyUsable(candidate: DirectoryCandidate): boolean {
  if (!candidate.userId) return false;
  return (
    candidate.employmentStatus === "ACTIVE" ||
    candidate.employmentStatus == null
  );
}

/** Engine rule: legacy rule, and never the subject or a Board member. */
function isEngineUsable(
  candidate: DirectoryCandidate,
  directory: RoutingDirectory,
): boolean {
  if (!isLegacyUsable(candidate)) return false;
  if (candidate.employeeId === directory.subject.employeeId) return false;
  if (directory.subject.userId && candidate.userId === directory.subject.userId) {
    return false;
  }
  if (isBoardWorkforce(candidate.workforceCategory)) return false;
  return true;
}

function pickChainHolder(
  seat: DirectorySeat,
  directory: RoutingDirectory,
): DirectoryCandidate | null {
  const usable = seat.candidates.filter((c) => isEngineUsable(c, directory));
  if (usable.length === 0) return null;
  return usable.find((c) => c.isActing) ?? usable[0] ?? null;
}

function toAssignee(
  candidate: DirectoryCandidate,
  seat: DirectorySeat | null,
): ResolvedAssignee {
  return {
    userId: candidate.userId!,
    employeeId: candidate.employeeId,
    positionId: seat?.positionId ?? null,
    positionTitle: seat?.positionTitle ?? null,
    name: candidate.userName ?? candidate.employeeName,
    email: candidate.userEmail,
  };
}

export type ChainWalkResult =
  | { ok: true; seat: DirectorySeat; holder: DirectoryCandidate; notes: string[] }
  | { ok: false; reason: "NO_REPORTING_LINE" | "NO_USABLE_AUTHORITY"; notes: string[] };

/**
 * Walk upward from `startSeatId` until a usable authority is found. Same
 * semantics as `resolveLeaveAuthorityAlongReportingLine`, plus the engine's
 * subject / Board exclusions.
 */
export function walkChain(
  startSeatId: string | null,
  directory: RoutingDirectory,
): ChainWalkResult {
  const notes: string[] = [];
  if (!startSeatId) return { ok: false, reason: "NO_REPORTING_LINE", notes };

  let currentId: string | null = startSeatId;
  const visited = new Set<string>();
  let hops = 0;

  while (currentId && hops < MAX_HOPS) {
    if (visited.has(currentId)) break;
    visited.add(currentId);
    const seat = directory.seatsById.get(currentId);
    if (!seat) break;

    if (seat.chartGroup === GOVERNANCE_CHART_GROUP) {
      notes.push(`Skipped governance seat ${seat.positionTitle}.`);
      currentId = seat.reportsToPositionId;
      hops += 1;
      continue;
    }

    const holder = pickChainHolder(seat, directory);
    if (holder) {
      return { ok: true, seat, holder, notes };
    }

    const boardHolder = seat.candidates.find(
      (c) => isLegacyUsable(c) && isBoardWorkforce(c.workforceCategory),
    );
    notes.push(
      boardHolder
        ? `Skipped ${seat.positionTitle}: held by a Board member (payroll-only).`
        : `Skipped ${seat.positionTitle}: no available holder.`,
    );
    currentId = seat.reportsToPositionId;
    hops += 1;
  }

  return { ok: false, reason: "NO_USABLE_AUTHORITY", notes };
}

function subjectStartSeatId(directory: RoutingDirectory): string | null {
  const { subject } = directory;
  if (!subject.positionId) return null;
  return (
    subject.assignmentReportsToPositionId ??
    directory.seatsById.get(subject.positionId)?.reportsToPositionId ??
    null
  );
}

function activePersonOverride(directory: RoutingDirectory) {
  return directory.personOverrides.find(
    (o) =>
      !o.revokedAt &&
      appliesToWorkflow(o.workflowKey, directory.workflowKey) &&
      isWithinDates(directory.asOf, o.effectiveFrom, o.effectiveTo),
  );
}

function userAsAssignee(
  userId: string,
  directory: RoutingDirectory,
): ResolvedAssignee | null {
  const user = directory.usersById.get(userId);
  if (!user || !user.isActive) return null;
  if (user.userId === directory.subject.userId) return null;
  if (user.employeeId && user.employeeId === directory.subject.employeeId) return null;
  if (isBoardWorkforce(user.workforceCategory)) return null;
  return {
    userId: user.userId,
    employeeId: user.employeeId,
    positionId: null,
    positionTitle: null,
    name: user.name,
    email: user.email,
  };
}

type RulePick =
  | {
      ok: true;
      source: WorkflowRouteSource;
      assignee: ResolvedAssignee | null;
      capabilityCode: string | null;
      notes: string[];
    }
  | { ok: false; message: string; notes: string[] };

function departmentHead(directory: RoutingDirectory, notes: string[]): RulePick | null {
  const subjectSeat = directory.subject.positionId
    ? directory.seatsById.get(directory.subject.positionId)
    : null;
  const headSeatId = subjectSeat?.headOfDepartmentPositionId ?? null;
  if (!headSeatId) return null;
  const headSeat = directory.seatsById.get(headSeatId);
  if (!headSeat || headSeat.chartGroup === GOVERNANCE_CHART_GROUP) return null;
  const holder = pickChainHolder(headSeat, directory);
  if (!holder) {
    notes.push(`Department head seat ${headSeat.positionTitle} has no available holder.`);
    return null;
  }
  return {
    ok: true,
    source: "DEPARTMENT_HEAD",
    assignee: toAssignee(holder, headSeat),
    capabilityCode: null,
    notes,
  };
}

function hrPool(directory: RoutingDirectory, notes: string[], source: WorkflowRouteSource, code?: string | null): RulePick {
  const capabilityCode = (code ?? directory.hrCapabilityCode).trim();
  const holders = (directory.capabilityHolders.get(capabilityCode) ?? []).filter(
    (userId) => {
      const user = directory.usersById.get(userId);
      return !user || !isBoardWorkforce(user.workforceCategory);
    },
  );
  if (holders.length === 0) {
    return {
      ok: false,
      message: `No users hold the ${capabilityCode} capability, so the request cannot be routed.`,
      notes,
    };
  }
  return { ok: true, source, assignee: null, capabilityCode, notes };
}

function resolveReportingLine(directory: RoutingDirectory): RulePick {
  const notes: string[] = [];

  const override = activePersonOverride(directory);
  if (override) {
    const assignee = userAsAssignee(override.approverUserId, directory);
    if (assignee) {
      return { ok: true, source: "PERSON_OVERRIDE", assignee, capabilityCode: null, notes };
    }
    notes.push("Person override skipped: approver unavailable, the subject, or a Board member.");
  }

  if (directory.subject.positionId) {
    const walk = walkChain(subjectStartSeatId(directory), directory);
    notes.push(...walk.notes);
    if (walk.ok) {
      return {
        ok: true,
        source: "POSITION_CHAIN",
        assignee: toAssignee(walk.holder, walk.seat),
        capabilityCode: null,
        notes,
      };
    }
    notes.push(
      walk.reason === "NO_REPORTING_LINE"
        ? "The position has no reporting line."
        : "No available authority on the reporting line.",
    );
  } else {
    notes.push("The employee has no position.");
  }

  const head = departmentHead(directory, notes);
  if (head) return head;

  return hrPool(directory, notes, "HR_FALLBACK");
}

function resolveHigherReportingLine(directory: RoutingDirectory): RulePick {
  const notes: string[] = [];
  if (directory.subject.positionId) {
    const immediate = walkChain(subjectStartSeatId(directory), directory);
    if (immediate.ok) {
      const higher = walkChain(immediate.seat.reportsToPositionId, directory);
      notes.push(...higher.notes);
      if (higher.ok) {
        return {
          ok: true,
          source: "POSITION_CHAIN",
          assignee: toAssignee(higher.holder, higher.seat),
          capabilityCode: null,
          notes,
        };
      }
    }
    notes.push("No higher officer above the immediate supervisor.");
  }
  const head = departmentHead(directory, notes);
  if (head) return head;
  return hrPool(directory, notes, "HR_FALLBACK");
}

function resolveNamedPosition(
  directory: RoutingDirectory,
  positionId: string | null,
): RulePick {
  const notes: string[] = [];
  const seat = positionId ? directory.seatsById.get(positionId) : undefined;
  if (seat) {
    // Legacy named-position rule: first holder with an active user
    // (employment status not checked), never the subject or a Board member.
    const holder = seat.candidates.find(
      (c) =>
        Boolean(c.userId) &&
        c.employeeId !== directory.subject.employeeId &&
        !isBoardWorkforce(c.workforceCategory),
    );
    if (holder) {
      return {
        ok: true,
        source: "NAMED_POSITION",
        assignee: toAssignee(holder, seat),
        capabilityCode: null,
        notes,
      };
    }
    notes.push(`Named position ${seat.positionTitle} is vacant or has no usable holder.`);
  } else {
    notes.push("We couldn't find the named position you chose. It may have been removed — refresh the page and choose again.");
  }
  return hrPool(directory, notes, "HR_FALLBACK");
}

function activeDelegation(
  directory: RoutingDirectory,
  fromUserId: string,
  kind: DirectoryDelegation["kind"],
): DirectoryDelegation | undefined {
  return directory.delegations.find(
    (d) =>
      d.kind === kind &&
      d.fromUserId === fromUserId &&
      !d.revokedAt &&
      appliesToWorkflow(d.workflowKey, directory.workflowKey) &&
      isWithinDates(directory.asOf, d.startsOn, d.endsOn),
  );
}

/**
 * The first person above `assignee` on the chart who is available (not away,
 * not the subject, not a Board member, not a governance seat). Null when
 * nobody above is available: the step stays with the away approver and the
 * usual reminders / escalation apply.
 */
export function nextAvailableAbove(
  assignee: ResolvedAssignee,
  directory: RoutingDirectory,
): ResolvedAssignee | null {
  const seatId = assignee.positionId ?? seatOfUser(assignee.userId, directory);
  let startId = seatId ? (directory.seatsById.get(seatId)?.reportsToPositionId ?? null) : null;
  for (let hops = 0; startId && hops < MAX_HOPS; hops += 1) {
    const walk = walkChain(startId, directory);
    if (!walk.ok) return null;
    const holder = walk.seat.candidates.find(
      (c) =>
        isEngineUsable(c, directory) &&
        Boolean(c.userId) &&
        !directory.unavailableUserIds.has(c.userId!),
    );
    if (holder) return toAssignee(holder, walk.seat);
    startId = walk.seat.reportsToPositionId;
  }
  return null;
}

/**
 * Apply a dated delegation, or an alternate when the assignee is away.
 * One hop only; a delegate who is the subject or a Board member is ignored.
 */
export function applyDelegation(
  assignee: ResolvedAssignee,
  directory: RoutingDirectory,
  options: { useSubjectBackup?: boolean } = {},
): {
  assignee: ResolvedAssignee;
  delegationId: string | null;
  delegationKind: DirectoryDelegation["kind"] | null;
  note: string | null;
} {
  const delegation = activeDelegation(directory, assignee.userId, "DELEGATION");
  if (delegation) {
    const delegate = userAsAssignee(delegation.toUserId, directory);
    if (delegate) {
      return {
        assignee: delegate,
        delegationId: delegation.id,
        delegationKind: "DELEGATION",
        note: `Delegated by ${assignee.name ?? "the approver"}.`,
      };
    }
  }
  if (directory.unavailableUserIds.has(assignee.userId)) {
    // The subject's own backup comes first (set in their approval path).
    if (options.useSubjectBackup && directory.subjectBackupUserId) {
      const backup = userAsAssignee(directory.subjectBackupUserId, directory);
      if (backup && backup.userId !== assignee.userId && !directory.unavailableUserIds.has(backup.userId)) {
        return {
          assignee: backup,
          delegationId: null,
          delegationKind: null,
          note: `Backup approver for ${directory.subject.employeeName}, because ${assignee.name ?? "the usual approver"} is away.`,
        };
      }
    }
    const alternate = activeDelegation(directory, assignee.userId, "ALTERNATE");
    if (alternate) {
      const alt = userAsAssignee(alternate.toUserId, directory);
      // An alternate who is away too is passed over: next person up instead.
      if (alt && !directory.unavailableUserIds.has(alt.userId)) {
        return {
          assignee: alt,
          delegationId: alternate.id,
          delegationKind: "ALTERNATE",
          note: `Alternate for ${assignee.name ?? "the approver"}, who is away.`,
        };
      }
    }
    // No alternate set: the next available person up the organisation chart
    // above the away approver (owner decision, 2 Dec 2026).
    const above = nextAvailableAbove(assignee, directory);
    if (above) {
      return {
        assignee: above,
        delegationId: null,
        delegationKind: null,
        note: `${assignee.name ?? "The approver"} is away and ${alternate ? "their alternate is away too" : "has no alternate"}: sent to ${above.name ?? "the next person up"}${above.positionTitle ? ` (${above.positionTitle})` : ""}.`,
      };
    }
  }
  return { assignee, delegationId: null, delegationKind: null, note: null };
}

/**
 * A step already waiting with someone who is now away (they went on leave
 * after it was routed): where it should move to, by the same rule as a new
 * route (alternate, else the next available person up). Null to leave it.
 */
export function awayCoverTarget(
  assigneeUserId: string,
  assigneePositionId: string | null,
  directory: RoutingDirectory,
  options: { useSubjectBackup?: boolean } = {},
): ReturnType<typeof applyDelegation> | null {
  if (!directory.unavailableUserIds.has(assigneeUserId)) return null;
  const current = userAsAssignee(assigneeUserId, directory);
  if (!current) return null;
  const moved = applyDelegation(
    { ...current, positionId: assigneePositionId ?? seatOfUser(assigneeUserId, directory) },
    directory,
    options,
  );
  return moved.assignee.userId === assigneeUserId ? null : moved;
}

export function resolveRouteStep(
  step: WorkflowDefinitionStepSpec,
  directory: RoutingDirectory,
): { ok: true; step: ResolvedRouteStep } | { ok: false; message: string } {
  let pick: RulePick;
  switch (step.assigneeRule) {
    case "REPORTING_LINE":
      pick = resolveReportingLine(directory);
      break;
    case "HIGHER_REPORTING_LINE":
      pick = resolveHigherReportingLine(directory);
      break;
    case "NAMED_POSITION":
      pick = resolveNamedPosition(directory, step.positionId);
      break;
    case "CAPABILITY_POOL":
      pick = hrPool(directory, [], "CAPABILITY_POOL", step.capabilityCode);
      break;
  }

  if (!pick.ok) {
    return { ok: false, message: `Step ${step.sequence}: ${pick.message}` };
  }

  let assignee = pick.assignee;
  let originalAssigneeUserId: string | null = null;
  let delegationId: string | null = null;
  let delegationKind: ResolvedRouteStep["delegationKind"] = null;
  const notes = [...pick.notes];

  if (assignee) {
    // The subject's backup covers their usual approver (the reporting line).
    const delegated = applyDelegation(assignee, directory, {
      useSubjectBackup: step.assigneeRule === "REPORTING_LINE",
    });
    if (delegated.assignee.userId !== assignee.userId) {
      originalAssigneeUserId = assignee.userId;
      assignee = delegated.assignee;
      delegationId = delegated.delegationId;
      delegationKind = delegated.delegationKind;
      if (delegated.note) notes.push(delegated.note);
    }
  }

  return {
    ok: true,
    step: {
      sequence: step.sequence,
      action: step.action,
      assigneeRule: step.assigneeRule,
      label: step.label,
      routeSource: pick.source,
      assignee,
      capabilityCode: pick.capabilityCode,
      originalAssigneeUserId,
      delegationId,
      delegationKind,
      notes,
      reminderAfterHours: step.reminderAfterHours ?? null,
      escalateAfterHours: step.escalateAfterHours ?? null,
    },
  };
}

/** Resolve every step of a definition for the directory's subject. */
export function resolveRoute(
  steps: WorkflowDefinitionStepSpec[],
  directory: RoutingDirectory,
): RouteResolution {
  if (isBoardWorkforce(directory.subject.workforceCategory)) {
    return {
      ok: false,
      message:
        "Board members are paid through payroll only — they are never routed through HR workflows.",
      failedSequence: steps[0]?.sequence ?? 1,
      steps: [],
    };
  }
  if (steps.length === 0) {
    return { ok: false, message: "The workflow has no steps.", failedSequence: 1, steps: [] };
  }

  const resolved: ResolvedRouteStep[] = [];
  for (const step of [...steps].sort((a, b) => a.sequence - b.sequence)) {
    const result = resolveRouteStep(step, directory);
    if (!result.ok) {
      return { ok: false, message: result.message, failedSequence: step.sequence, steps: resolved };
    }
    resolved.push(result.step);
  }
  return { ok: true, steps: resolved };
}

/** The seat a user currently holds (first match), for escalating delegated steps. */
export function seatOfUser(userId: string | null, directory: RoutingDirectory): string | null {
  if (!userId) return null;
  for (const seat of directory.seatsById.values()) {
    if (seat.candidates.some((c) => c.userId === userId)) return seat.positionId;
  }
  return null;
}

/**
 * Escalation target for a pending step: the next available authority above
 * the current assignee's seat; else the HR pool.
 */
export function resolveEscalationTarget(
  fromPositionId: string | null,
  directory: RoutingDirectory,
): { source: WorkflowRouteSource; assignee: ResolvedAssignee | null; capabilityCode: string | null } | null {
  if (fromPositionId) {
    const seat = directory.seatsById.get(fromPositionId);
    const walk = walkChain(seat?.reportsToPositionId ?? null, directory);
    if (walk.ok) {
      return {
        source: "POSITION_CHAIN",
        assignee: toAssignee(walk.holder, walk.seat),
        capabilityCode: null,
      };
    }
  }
  const pool = hrPool(directory, [], "HR_FALLBACK");
  return pool.ok
    ? { source: "HR_FALLBACK", assignee: null, capabilityCode: pool.capabilityCode }
    : null;
}
