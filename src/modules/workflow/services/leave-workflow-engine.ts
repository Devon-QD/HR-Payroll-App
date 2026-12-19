/**
 * Leave ↔ workflow engine bridge.
 *
 * SHADOW (default): legacy leave routing decides. At submit the engine
 * resolves its own route for the same policy and stores it beside the
 * request with a comparison; legacy decisions are mirrored onto the engine
 * tasks so the timeline and agreement report stay current. Shadow writes are
 * best-effort and can never block or change a legacy decision.
 *
 * AUTHORITATIVE (setting `workflow.engine.leaveMode`): the engine's route
 * (person override → position chain → department head → HR, delegation,
 * alternates) is what the legacy step rows are created from. Decisions are
 * still recorded once, on the legacy step rows (balances move exactly as
 * before); engine tasks mirror them.
 */

import type { LeaveRequestStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveLeaveCategoryPipelineForEmployee } from "@/src/modules/hr/data/resolve-leave-workflow-pipeline";
import type { ResolvedPipelineAssignee } from "@/src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import type {
  LeaveCategoryPipelineKey,
  LeaveCategoryPipelineStep,
  LeavePipelineAssigneeKind,
  LeavePipelineKind,
} from "@/src/modules/hr/lib/leave-category-pipeline";
import { loadRoutingDirectory } from "@/src/modules/workflow/data/load-routing-directory";
import { resolveEngineActorAuthority } from "@/src/modules/workflow/lib/actor-authority";
import type {
  ResolvedRouteStep,
  RouteResolution,
  WorkflowAssigneeRule,
  WorkflowDefinitionSpec,
} from "@/src/modules/workflow/lib/engine-types";
import { resolveRoute, resolveRouteStep } from "@/src/modules/workflow/lib/route-resolver";
import {
  DEFAULT_WORKFLOW_ENGINE_SETTINGS,
  parseWorkflowEngineSettings,
  WORKFLOW_ENGINE_SETTING_CODE,
  type WorkflowEngineSettings,
} from "@/src/modules/workflow/lib/workflow-engine-settings";
import {
  assigneeKindToRule,
  LEAVE_ORG_SOURCE_KEY,
  LEAVE_SOURCE_ORG,
  LEAVE_SOURCE_PROFILE,
  LEAVE_SUBJECT_TYPE,
  LEAVE_WORKFLOW_KEY,
  leaveDefinitionSpec,
} from "@/src/modules/workflow/leave/leave-definitions";
import {
  compareLeaveRoutes,
  type LegacyRouteStep,
  type RouteComparison,
} from "@/src/modules/workflow/leave/leave-route-compare";
import { ensureWorkflowDefinition } from "@/src/modules/workflow/services/workflow-definitions";

export const WORKFLOW_OVERRIDE_CAPABILITY = "leave.manage";

export async function getWorkflowEngineSettings(
  organizationId: string,
): Promise<WorkflowEngineSettings> {
  const row = await prisma.domainSetting.findUnique({
    where: {
      organizationId_settingCode: {
        organizationId,
        settingCode: WORKFLOW_ENGINE_SETTING_CODE,
      },
    },
    select: { value: true, status: true },
  });
  if (!row || row.status !== "ACTIVE") return { ...DEFAULT_WORKFLOW_ENGINE_SETTINGS };
  return parseWorkflowEngineSettings(row.value);
}

/** Which engine instance (if any) a leave request has; AUTHORITATIVE wins. */
export async function getLeaveRequestEngineMode(
  leaveRequestId: string,
): Promise<"SHADOW" | "AUTHORITATIVE" | null> {
  const rows = await prisma.workflowInstance.findMany({
    where: { subjectType: LEAVE_SUBJECT_TYPE, subjectId: leaveRequestId },
    select: { mode: true },
  });
  if (rows.some((r) => r.mode === "AUTHORITATIVE")) return "AUTHORITATIVE";
  return rows.length > 0 ? "SHADOW" : null;
}

export async function isLeaveEngineAuthoritative(organizationId: string): Promise<boolean> {
  return (await getWorkflowEngineSettings(organizationId)).leaveMode === "AUTHORITATIVE";
}

// ---------------------------------------------------------------------------
// Route resolution
// ---------------------------------------------------------------------------

export type LeaveEngineRoute = {
  spec: WorkflowDefinitionSpec;
  policy: {
    source: string;
    profileId: string | null;
    profileName: string | null;
    category: LeaveCategoryPipelineKey;
  };
  route: RouteResolution;
};

/** Engine route for one employee and leave category (no writes). */
export async function resolveLeaveEngineRoute(input: {
  organizationId: string;
  employeeId: string;
  category: string | null | undefined;
  asOf?: Date;
}): Promise<LeaveEngineRoute> {
  const resolution = await resolveLeaveCategoryPipelineForEmployee({
    organizationId: input.organizationId,
    employeeId: input.employeeId,
    category: input.category,
  });
  const fromProfile = resolution.source !== "org_category" && resolution.profileId;
  const spec = leaveDefinitionSpec({
    sourceType: fromProfile ? LEAVE_SOURCE_PROFILE : LEAVE_SOURCE_ORG,
    sourceKey: fromProfile ? resolution.profileId! : LEAVE_ORG_SOURCE_KEY,
    sourceName: fromProfile ? (resolution.profileName ?? "Profile") : "Organisation default",
    category: resolution.category,
    pipeline: resolution.pipeline,
  });
  const directory = await loadRoutingDirectory({
    organizationId: input.organizationId,
    subjectEmployeeId: input.employeeId,
    workflowKey: LEAVE_WORKFLOW_KEY,
    asOf: input.asOf,
    capabilityCodes: spec.steps
      .map((s) => s.capabilityCode)
      .filter((c): c is string => Boolean(c)),
  });
  const route: RouteResolution = directory
    ? resolveRoute(spec.steps, directory)
    : { ok: false, message: "We couldn't find this employee. Their record may have been deleted — refresh the page.", failedSequence: 1, steps: [] };
  return {
    spec,
    policy: {
      source: resolution.source,
      profileId: resolution.profileId,
      profileName: resolution.profileName,
      category: resolution.category,
    },
    route,
  };
}

function ruleToAssigneeKind(rule: WorkflowAssigneeRule): LeavePipelineAssigneeKind {
  switch (rule) {
    case "REPORTING_LINE":
      return "IMMEDIATE_SUPERVISOR";
    case "HIGHER_REPORTING_LINE":
      return "REPORTING_LINE_MANAGER";
    case "NAMED_POSITION":
      return "POSITION";
    case "CAPABILITY_POOL":
      return "CAPABILITY";
  }
}

/** Engine step → the shape the legacy leave actions already consume. */
export function engineStepToPipelineAssignee(step: ResolvedRouteStep): ResolvedPipelineAssignee {
  return {
    sequenceNumber: step.sequence,
    assigneeKind: ruleToAssigneeKind(step.assigneeRule),
    label: step.label,
    capabilityCode: step.assignee ? null : step.capabilityCode,
    positionId: step.assignee?.positionId ?? null,
    positionTitle: step.assignee?.positionTitle ?? null,
    userId: step.assignee?.userId ?? null,
    userEmail: step.assignee?.email ?? null,
    userName: step.assignee?.name ?? null,
    employeeId: step.assignee?.employeeId ?? null,
    employeeName: step.assignee?.name ?? null,
    isCapabilityPool: step.assignee == null,
  };
}

/** Authoritative mode: resolve one later step when the previous approves. */
export async function resolveLeaveEngineStepAssignee(input: {
  organizationId: string;
  employeeId: string;
  step: LeaveCategoryPipelineStep;
  pipelineKind: LeavePipelineKind;
  sequenceNumber: number;
}): Promise<{ ok: true; assignee: ResolvedPipelineAssignee } | { ok: false; message: string }> {
  const directory = await loadRoutingDirectory({
    organizationId: input.organizationId,
    subjectEmployeeId: input.employeeId,
    workflowKey: LEAVE_WORKFLOW_KEY,
    capabilityCodes: input.step.capabilityCode ? [input.step.capabilityCode] : [],
  });
  if (!directory) return { ok: false, message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  const result = resolveRouteStep(
    {
      sequence: input.sequenceNumber,
      action: input.pipelineKind,
      assigneeRule: assigneeKindToRule(input.step.assigneeKind),
      positionId: input.step.positionId ?? null,
      capabilityCode: input.step.capabilityCode ?? null,
      label: input.step.label ?? null,
    },
    directory,
  );
  if (!result.ok) return { ok: false, message: result.message };
  return { ok: true, assignee: engineStepToPipelineAssignee(result.step) };
}

export function legacyStepsFromAssignees(
  kind: LeavePipelineKind,
  assignees: ResolvedPipelineAssignee[],
): LegacyRouteStep[] {
  return assignees.map((a) => ({
    sequence: a.sequenceNumber,
    action: kind,
    assigneeUserId: a.userId,
    isPool: a.isCapabilityPool,
    capabilityCode: a.capabilityCode,
    decided: false,
  }));
}

// ---------------------------------------------------------------------------
// Instance start
// ---------------------------------------------------------------------------

function routeSnapshot(engine: LeaveEngineRoute): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify({
      version: 1,
      policy: engine.policy,
      ok: engine.route.ok,
      message: engine.route.ok ? null : engine.route.message,
      steps: engine.route.steps,
    }),
  ) as Prisma.InputJsonValue;
}

/**
 * Create the engine instance for a submitted leave request. Idempotent per
 * (request, mode). Never throws to the caller in SHADOW mode.
 */
export async function recordLeaveWorkflowStart(input: {
  organizationId: string;
  leaveRequestId: string;
  employeeId: string;
  mode: "SHADOW" | "AUTHORITATIVE";
  engine: LeaveEngineRoute;
  legacySteps: LegacyRouteStep[];
  /** Legacy refused to route (engine-authoritative fallbacks only). */
  legacyError?: string | null;
  startedByUserId: string | null;
  resubmissionOfSubjectId?: string | null;
}): Promise<{ instanceId: string; comparison: RouteComparison } | null> {
  const run = async () => {
    const definition = await ensureWorkflowDefinition({
      organizationId: input.organizationId,
      spec: input.engine.spec,
      createdByUserId: input.startedByUserId,
    });
    const comparison = compareLeaveRoutes({
      legacy: input.legacySteps,
      legacyError: input.legacyError ?? null,
      engine: input.engine.route.ok
        ? { ok: true, steps: input.engine.route.steps }
        : { ok: false, message: input.engine.route.message },
    });
    const now = new Date();
    const steps = input.engine.route.steps;

    const instance = await prisma.$transaction(async (tx) => {
      const existing = await tx.workflowInstance.findUnique({
        where: {
          subjectType_subjectId_mode: {
            subjectType: LEAVE_SUBJECT_TYPE,
            subjectId: input.leaveRequestId,
            mode: input.mode,
          },
        },
        select: { id: true },
      });
      if (existing) return existing;

      const created = await tx.workflowInstance.create({
        data: {
          organizationId: input.organizationId,
          definitionId: definition.id,
          workflowKey: LEAVE_WORKFLOW_KEY,
          subjectType: LEAVE_SUBJECT_TYPE,
          subjectId: input.leaveRequestId,
          subjectEmployeeId: input.employeeId,
          mode: input.mode,
          routeSnapshot: routeSnapshot(input.engine),
          agreesWithLegacy: comparison.agrees,
          comparison: JSON.parse(JSON.stringify(comparison)) as Prisma.InputJsonValue,
          resubmissionOfSubjectId: input.resubmissionOfSubjectId ?? null,
          startedByUserId: input.startedByUserId,
          tasks: {
            create: steps.map((step, index) => ({
              sequence: step.sequence,
              action: step.action,
              assigneeRule: step.assigneeRule,
              routeSource: step.routeSource,
              label: step.label,
              assigneeUserId: step.assignee?.userId ?? null,
              assigneeEmployeeId: step.assignee?.employeeId ?? null,
              assigneePositionId: step.assignee?.positionId ?? null,
              capabilityCode: step.assignee ? null : step.capabilityCode,
              originalAssigneeUserId: step.originalAssigneeUserId,
              delegationId: step.delegationId,
              status: index === 0 ? ("PENDING" as const) : ("WAITING" as const),
              activatedAt: index === 0 ? now : null,
            })),
          },
        },
        select: { id: true },
      });

      await tx.workflowEvent.create({
        data: {
          instanceId: created.id,
          eventType: input.resubmissionOfSubjectId ? "RESUBMITTED" : "STARTED",
          actorUserId: input.startedByUserId,
          data: {
            mode: input.mode,
            policy: input.engine.policy,
            resubmissionOfSubjectId: input.resubmissionOfSubjectId ?? null,
          },
        },
      });
      await tx.workflowEvent.create({
        data: {
          instanceId: created.id,
          eventType: "SHADOW_COMPARED",
          data: JSON.parse(JSON.stringify(comparison)) as Prisma.InputJsonValue,
        },
      });
      return created;
    });

    if (input.resubmissionOfSubjectId) {
      const previous = await prisma.workflowInstance.findMany({
        where: { subjectType: LEAVE_SUBJECT_TYPE, subjectId: input.resubmissionOfSubjectId },
        select: { id: true },
      });
      for (const prev of previous) {
        await prisma.workflowEvent.create({
          data: {
            instanceId: prev.id,
            eventType: "RESUBMITTED",
            actorUserId: input.startedByUserId,
            data: { resubmittedAsSubjectId: input.leaveRequestId },
          },
        });
      }
    }

    return { instanceId: instance.id, comparison };
  };

  try {
    return await run();
  } catch (error) {
    // The legacy step rows are already committed (built from the engine
    // route in authoritative mode), so the request is routed either way.
    console.error("Workflow instance start failed (leave request unaffected):", error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Mirror legacy outcomes onto engine tasks (reconcile)
// ---------------------------------------------------------------------------

export type LeaveWorkflowEventInput = {
  eventType:
    | "APPROVED"
    | "REJECTED"
    | "ACKNOWLEDGED"
    | "RETURNED"
    | "CANCELLED"
    | "WITHDRAWN"
    | "COMMENTED"
    | "OVERRIDDEN"
    | "REMINDED"
    | "ESCALATED";
  sequence?: number | null;
  actorUserId: string | null;
  comment?: string | null;
  isOverride?: boolean;
  overrideReason?: string | null;
  /** Delegate acting for this user (dated delegation / alternate). */
  onBehalfOfUserId?: string | null;
  delegationId?: string | null;
};

function instanceStatusFor(status: LeaveRequestStatus) {
  switch (status) {
    case "APPROVED":
    case "RECEIVED":
      return "COMPLETED" as const;
    case "REJECTED":
      return "REJECTED" as const;
    case "RETURNED":
      return "RETURNED" as const;
    case "CANCELLED":
    case "WITHDRAWN":
      return "CANCELLED" as const;
    default:
      return "ACTIVE" as const;
  }
}

const TERMINAL = new Set(["APPROVED", "RECEIVED", "REJECTED", "RETURNED", "CANCELLED", "WITHDRAWN"]);

/**
 * Bring every engine instance of a leave request in line with the legacy
 * rows (the record of decision), then append the event. Safe to call
 * repeatedly; failures are logged, never thrown.
 */
export async function syncLeaveWorkflow(
  leaveRequestId: string,
  event?: LeaveWorkflowEventInput,
): Promise<void> {
  try {
    const [request, instances] = await Promise.all([
      prisma.leaveRequest.findUnique({
        where: { id: leaveRequestId },
        select: {
          status: true,
          approvalSteps: {
            select: {
              stepNumber: true,
              status: true,
              approverUserId: true,
              approverPositionId: true,
              assignedAt: true,
              decidedAt: true,
              decisionComment: true,
            },
          },
          acknowledgements: {
            select: {
              sequenceNumber: true,
              status: true,
              acknowledgerUserId: true,
              positionId: true,
              assignedAt: true,
              acknowledgedAt: true,
              comment: true,
            },
          },
        },
      }),
      prisma.workflowInstance.findMany({
        // Requests on the governance engine are never mirrored.
        where: { engineVersion: 1, subjectType: LEAVE_SUBJECT_TYPE, subjectId: leaveRequestId },
        include: { tasks: true },
      }),
    ]);
    if (!request || instances.length === 0) return;

    const terminal = TERMINAL.has(request.status);
    const now = new Date();

    for (const instance of instances) {
      const pendingAckSeqs = request.acknowledgements
        .filter((a) => a.status === "PENDING")
        .map((a) => a.sequenceNumber);
      const firstPendingAck = pendingAckSeqs.length ? Math.min(...pendingAckSeqs) : null;

      for (const task of instance.tasks) {
        const approval = request.approvalSteps.find((s) => s.stepNumber === task.sequence);
        const ack = request.acknowledgements.find((a) => a.sequenceNumber === task.sequence);
        const row =
          task.action === "APPROVE"
            ? approval && {
                status: approval.status as string,
                userId: approval.approverUserId,
                positionId: approval.approverPositionId,
                assignedAt: approval.assignedAt,
                decidedAt: approval.decidedAt,
                comment: approval.decisionComment,
              }
            : ack && {
                status: ack.status as string,
                userId: ack.acknowledgerUserId,
                positionId: ack.positionId,
                assignedAt: ack.assignedAt,
                decidedAt: ack.acknowledgedAt,
                comment: ack.comment,
              };

        let status = task.status as string;
        if (row) {
          switch (row.status) {
            case "PENDING":
              status =
                task.action === "ACKNOWLEDGE" && firstPendingAck != null && task.sequence !== firstPendingAck
                  ? "WAITING"
                  : "PENDING";
              break;
            case "APPROVED":
            case "REJECTED":
            case "ACKNOWLEDGED":
            case "SKIPPED":
              status = row.status;
              break;
            case "CANCELLED":
              status =
                request.status === "RETURNED" &&
                event?.eventType === "RETURNED" &&
                event.sequence === task.sequence
                  ? "RETURNED"
                  : task.status === "RETURNED"
                    ? "RETURNED"
                    : "CANCELLED";
              break;
          }
        } else if (terminal) {
          if (task.status === "WAITING" || task.status === "PENDING") {
            status =
              request.status === "CANCELLED" || request.status === "WITHDRAWN"
                ? "CANCELLED"
                : "SKIPPED";
          }
        } else if (task.status === "PENDING" && task.sequence !== 1) {
          status = "WAITING";
        }

        const decided = ["APPROVED", "REJECTED", "ACKNOWLEDGED"].includes(status);
        const isEventTask = event?.sequence != null && event.sequence === task.sequence;
        const data: Prisma.WorkflowTaskUpdateInput = {};
        if (status !== task.status) data.status = status as never;
        if (status === "PENDING" && !task.activatedAt) data.activatedAt = row?.assignedAt ?? now;
        if (decided && !task.decidedAt) {
          data.decidedAt = row?.decidedAt ?? now;
          data.decidedByUserId =
            isEventTask && event?.actorUserId ? event.actorUserId : (row?.userId ?? null);
          data.decisionComment = row?.comment ?? (isEventTask ? (event?.comment ?? null) : null);
        }
        if (status === "RETURNED" && !task.decidedAt && isEventTask) {
          data.decidedAt = now;
          data.decidedByUserId = event?.actorUserId ?? null;
          data.decisionComment = event?.comment ?? null;
        }
        if (isEventTask && event?.isOverride && !task.isOverride) {
          data.isOverride = true;
          data.overrideReason = event.overrideReason ?? null;
        }
        // Authoritative: the legacy row is the live assignment (escalation
        // may have moved it); keep the task naming the same person.
        if (
          instance.mode === "AUTHORITATIVE" &&
          status === "PENDING" &&
          row &&
          (row.userId ?? null) !== (task.assigneeUserId ?? null)
        ) {
          data.assigneeUserId = row.userId ?? null;
          data.assigneePositionId = row.positionId ?? null;
        }
        if (Object.keys(data).length > 0) {
          await prisma.workflowTask.update({ where: { id: task.id }, data });
        }
      }

      const nextStatus = instanceStatusFor(request.status);
      if (nextStatus !== instance.status) {
        await prisma.workflowInstance.update({
          where: { id: instance.id },
          data: {
            status: nextStatus,
            completedAt: nextStatus === "ACTIVE" ? null : now,
          },
        });
      }

      if (event) {
        const task = instance.tasks.find((t) => t.sequence === event.sequence);
        await prisma.workflowEvent.create({
          data: {
            instanceId: instance.id,
            taskId: task?.id ?? null,
            eventType: event.eventType,
            actorUserId: event.actorUserId,
            comment: event.comment ?? null,
            data: {
              isOverride: event.isOverride ?? false,
              overrideReason: event.overrideReason ?? null,
              onBehalfOfUserId: event.onBehalfOfUserId ?? null,
              delegationId: event.delegationId ?? null,
              leaveStatus: request.status,
            },
          },
        });
      }
    }
  } catch (error) {
    console.error("Workflow sync failed (legacy leave state unaffected):", error);
  }
}

// ---------------------------------------------------------------------------
// Delegated authority (authoritative instances only)
// ---------------------------------------------------------------------------

/**
 * When the engine is authoritative for this request and the actor holds an
 * active delegation (or alternate, while the assignee is away) from one of
 * the given assignees, return that assignee. Self-delegation is impossible:
 * the subject is blocked before this is consulted.
 */
export async function findLeaveDelegatedAuthority(input: {
  organizationId: string;
  leaveRequestId: string;
  subjectEmployeeId: string;
  actorUserId: string;
  actorEmployeeId: string | null;
  assigneeUserIds: Array<string | null>;
}): Promise<{ onBehalfOfUserId: string; delegationId: string } | null> {
  const instance = await prisma.workflowInstance.findUnique({
    where: {
      subjectType_subjectId_mode: {
        subjectType: LEAVE_SUBJECT_TYPE,
        subjectId: input.leaveRequestId,
        mode: "AUTHORITATIVE",
      },
    },
    select: { id: true, engineVersion: true },
  });
  if (!instance || instance.engineVersion !== 1) return null;

  const assignees = input.assigneeUserIds.filter((id): id is string => Boolean(id));
  if (assignees.length === 0) return null;

  const today = new Date();
  const [delegations, away, subject] = await Promise.all([
    prisma.workflowDelegation.findMany({
      where: {
        organizationId: input.organizationId,
        toUserId: input.actorUserId,
        fromUserId: { in: assignees },
        revokedAt: null,
        // Scoped temporary authority is only read by the governance engine.
        reference: null,
      },
    }),
    prisma.leaveRequest.findMany({
      where: {
        organizationId: input.organizationId,
        status: { in: ["APPROVED", "RECEIVED"] },
        startDate: { lte: today },
        endDate: { gte: today },
        employee: { user: { id: { in: assignees } } },
      },
      select: { employee: { select: { user: { select: { id: true } } } } },
    }),
    prisma.employee.findUnique({
      where: { id: input.subjectEmployeeId },
      select: { user: { select: { id: true } } },
    }),
  ]);
  const unavailable = new Set(
    away.map((r) => r.employee.user?.id).filter((id): id is string => Boolean(id)),
  );

  for (const assigneeUserId of assignees) {
    const result = resolveEngineActorAuthority({
      actorUserId: input.actorUserId,
      actorEmployeeId: input.actorEmployeeId,
      actorPermissions: [],
      subjectEmployeeId: input.subjectEmployeeId,
      subjectUserId: subject?.user?.id ?? null,
      task: { assigneeUserId, capabilityCode: null },
      workflowKey: LEAVE_WORKFLOW_KEY,
      asOf: today,
      delegationsToActor: delegations.map((d) => ({
        id: d.id,
        kind: d.kind,
        fromUserId: d.fromUserId,
        toUserId: d.toUserId,
        workflowKey: d.workflowKey,
        startsOn: d.startsOn,
        endsOn: d.endsOn,
        revokedAt: d.revokedAt,
      })),
      unavailableUserIds: unavailable,
      overrideCapability: WORKFLOW_OVERRIDE_CAPABILITY,
    });
    if (result.authority === "delegate" && result.delegationId) {
      return { onBehalfOfUserId: assigneeUserId, delegationId: result.delegationId };
    }
  }
  return null;
}
