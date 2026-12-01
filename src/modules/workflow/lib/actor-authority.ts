/**
 * Who may act on a pending engine task — pure.
 *
 * Order of checks:
 *   1. self   — the actor is the subject: always blocked (no self-approval,
 *               no self-acknowledgement, no self-return).
 *   2. assigned — the task names the actor.
 *   3. delegate — the actor holds an active dated delegation (or a standing
 *               alternate while the assignee is away) from the assignee.
 *   4. pool   — capability-pool task and the actor holds that capability.
 *   5. override — the actor holds the override capability: allowed only with
 *               a written reason, recorded as its own audit event.
 *   6. none.
 */

import {
  isWithinDates,
} from "@/src/modules/workflow/lib/route-resolver";
import type { DirectoryDelegation } from "@/src/modules/workflow/lib/engine-types";

export type EngineActorAuthority =
  | "self_blocked"
  | "assigned"
  | "delegate"
  | "pool"
  | "override"
  | "none";

export function resolveEngineActorAuthority(input: {
  actorUserId: string;
  actorEmployeeId: string | null;
  actorPermissions: readonly string[];
  subjectEmployeeId: string;
  subjectUserId: string | null;
  task: { assigneeUserId: string | null; capabilityCode: string | null };
  workflowKey: string;
  asOf: Date;
  /** Delegations to the actor (any kind); filtered here. */
  delegationsToActor: DirectoryDelegation[];
  /** Assignees currently away (for ALTERNATE). */
  unavailableUserIds?: ReadonlySet<string>;
  overrideCapability: string;
}): { authority: EngineActorAuthority; delegationId: string | null } {
  const isSelf =
    (input.actorEmployeeId != null &&
      input.actorEmployeeId === input.subjectEmployeeId) ||
    (input.subjectUserId != null && input.actorUserId === input.subjectUserId);
  if (isSelf) return { authority: "self_blocked", delegationId: null };

  const { task } = input;
  if (task.assigneeUserId && task.assigneeUserId === input.actorUserId) {
    return { authority: "assigned", delegationId: null };
  }

  if (task.assigneeUserId) {
    const delegation = input.delegationsToActor.find(
      (d) =>
        d.toUserId === input.actorUserId &&
        d.fromUserId === task.assigneeUserId &&
        !d.revokedAt &&
        (d.workflowKey == null || d.workflowKey === input.workflowKey) &&
        isWithinDates(input.asOf, d.startsOn, d.endsOn) &&
        (d.kind === "DELEGATION" ||
          (input.unavailableUserIds?.has(task.assigneeUserId) ?? false)),
    );
    if (delegation) return { authority: "delegate", delegationId: delegation.id };
  }

  if (
    !task.assigneeUserId &&
    task.capabilityCode &&
    input.actorPermissions.includes(task.capabilityCode)
  ) {
    return { authority: "pool", delegationId: null };
  }

  if (input.actorPermissions.includes(input.overrideCapability)) {
    return { authority: "override", delegationId: null };
  }

  return { authority: "none", delegationId: null };
}
