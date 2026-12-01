import { prisma } from "@/lib/prisma";
import { parseLeaveCategoryPipelineSnapshot } from "@/src/modules/hr/lib/leave-category-pipeline";
import { LEAVE_SUBJECT_TYPE } from "@/src/modules/workflow/leave/leave-definitions";
import type { RouteComparison } from "@/src/modules/workflow/leave/leave-route-compare";

export type TimelineStepStatus =
  | "WAITING"
  | "PENDING"
  | "APPROVED"
  | "ACKNOWLEDGED"
  | "REJECTED"
  | "RETURNED"
  | "SKIPPED"
  | "CANCELLED";

export type LeaveTimelineStep = {
  sequence: number;
  action: "APPROVE" | "ACKNOWLEDGE";
  label: string;
  status: TimelineStepStatus;
  /** Person the step is with (null for a pool such as HR). */
  assigneeName: string | null;
  assigneeTitle: string | null;
  poolLabel: string | null;
  routeSource: string | null;
  delegatedFromName: string | null;
  escalated: boolean;
  decidedByName: string | null;
  decidedAt: string | null;
  comment: string | null;
  isOverride: boolean;
  /** Only for viewers holding leave.manage. */
  overrideReason: string | null;
  since: string | null;
};

export type LeaveTimelineEvent = {
  id: string;
  type: string;
  actorName: string | null;
  at: string;
  comment: string | null;
  onBehalfOfName: string | null;
};

export type LeaveWorkflowTimeline = {
  mode: "LEGACY" | "SHADOW" | "AUTHORITATIVE";
  steps: LeaveTimelineStep[];
  events: LeaveTimelineEvent[];
  /** Shadow comparison, only for leave.manage viewers. */
  comparison: Pick<RouteComparison, "agrees" | "explained" | "differences"> | null;
  resubmissionOf: { id: string; requestNumber: string | null } | null;
  resubmittedAs: { id: string; requestNumber: string | null } | null;
};

function capabilityLabel(code: string | null): string {
  if (!code || code === "leave.manage") return "HR (leave managers)";
  return `Holders of ${code}`;
}

/**
 * Route + history for one leave request. The caller has already checked the
 * viewer may see the request (participants and leave.manage only); override
 * reasons and the shadow comparison are further limited to leave.manage.
 */
export async function getLeaveWorkflowTimeline(input: {
  leaveRequestId: string;
  canManageLeave: boolean;
}): Promise<LeaveWorkflowTimeline | null> {
  const request = await prisma.leaveRequest.findUnique({
    where: { id: input.leaveRequestId },
    select: {
      id: true,
      status: true,
      submittedAt: true,
      createdAt: true,
      createdByUserId: true,
      pipelineSnapshot: true,
      approvalSteps: { orderBy: { stepNumber: "asc" } },
      acknowledgements: { orderBy: { sequenceNumber: "asc" } },
    },
  });
  if (!request) return null;

  const instances = await prisma.workflowInstance.findMany({
    where: { subjectType: LEAVE_SUBJECT_TYPE, subjectId: request.id },
    include: {
      tasks: { orderBy: { sequence: "asc" } },
      events: { orderBy: { createdAt: "asc" } },
    },
  });
  const instance =
    instances.find((i) => i.mode === "AUTHORITATIVE") ?? instances.find((i) => i.mode === "SHADOW") ?? null;

  const resubmittedAsInstance = await prisma.workflowInstance.findFirst({
    where: { subjectType: LEAVE_SUBJECT_TYPE, resubmissionOfSubjectId: request.id },
    select: { subjectId: true },
  });
  const linkedIds = [instance?.resubmissionOfSubjectId, resubmittedAsInstance?.subjectId].filter(
    (id): id is string => Boolean(id),
  );
  const linked = linkedIds.length
    ? await prisma.leaveRequest.findMany({
        where: { id: { in: linkedIds } },
        select: { id: true, requestNumber: true },
      })
    : [];

  const userIds = new Set<string>();
  const positionIds = new Set<string>();
  for (const s of request.approvalSteps) {
    if (s.approverUserId) userIds.add(s.approverUserId);
    if (s.approverPositionId) positionIds.add(s.approverPositionId);
  }
  for (const a of request.acknowledgements) {
    if (a.acknowledgerUserId) userIds.add(a.acknowledgerUserId);
    if (a.positionId) positionIds.add(a.positionId);
  }
  for (const t of instance?.tasks ?? []) {
    for (const id of [t.assigneeUserId, t.originalAssigneeUserId, t.decidedByUserId]) if (id) userIds.add(id);
    if (t.assigneePositionId) positionIds.add(t.assigneePositionId);
  }
  for (const e of instance?.events ?? []) {
    if (e.actorUserId) userIds.add(e.actorUserId);
    const data = (e.data ?? {}) as Record<string, unknown>;
    if (typeof data.onBehalfOfUserId === "string") userIds.add(data.onBehalfOfUserId);
  }
  if (request.createdByUserId) userIds.add(request.createdByUserId);

  const [users, positions] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: [...userIds] } },
      select: { id: true, firstName: true, lastName: true },
    }),
    prisma.position.findMany({
      where: { id: { in: [...positionIds] } },
      select: { id: true, title: true },
    }),
  ]);
  const nameOf = (id: string | null | undefined) => {
    const u = id ? users.find((x) => x.id === id) : null;
    return u ? `${u.firstName} ${u.lastName}` : null;
  };
  const titleOf = (id: string | null | undefined) =>
    (id ? positions.find((p) => p.id === id)?.title : null) ?? null;

  const snapshot = parseLeaveCategoryPipelineSnapshot(request.pipelineSnapshot);
  const sequences = new Set<number>();
  snapshot?.steps.forEach((_, index) => sequences.add(index + 1));
  request.approvalSteps.forEach((s) => sequences.add(s.stepNumber));
  request.acknowledgements.forEach((a) => sequences.add(a.sequenceNumber));
  instance?.tasks.forEach((t) => sequences.add(t.sequence));

  const steps: LeaveTimelineStep[] = [...sequences]
    .sort((a, b) => a - b)
    .map((sequence) => {
      const def = snapshot?.steps[sequence - 1];
      const task = instance?.tasks.find((t) => t.sequence === sequence) ?? null;
      const approval = request.approvalSteps.find((s) => s.stepNumber === sequence);
      const ack = request.acknowledgements.find((a) => a.sequenceNumber === sequence);
      const action: "APPROVE" | "ACKNOWLEDGE" =
        snapshot?.kind ?? (ack ? "ACKNOWLEDGE" : "APPROVE");
      const isPoolDef = def?.assigneeKind === "CAPABILITY";

      // The legacy row is the record of decision; the engine task adds route
      // details (source, delegation, escalation) and predicts later steps.
      let status: TimelineStepStatus = (task?.status as TimelineStepStatus | undefined) ?? "WAITING";
      let assigneeUserId: string | null = task?.assigneeUserId ?? null;
      let positionId: string | null = task?.assigneePositionId ?? null;
      let decidedAt: Date | null = task?.decidedAt ?? null;
      let decidedBy: string | null = task?.decidedByUserId ?? null;
      let comment: string | null = task?.decisionComment ?? null;
      let since: Date | null = task?.activatedAt ?? null;
      const row = action === "APPROVE" ? approval : ack;
      if (row) {
        const rowStatus = row.status as string;
        status =
          rowStatus === "CANCELLED" && task?.status === "RETURNED"
            ? "RETURNED"
            : (rowStatus as TimelineStepStatus);
        if (rowStatus === "PENDING" && action === "ACKNOWLEDGE" && task?.status === "WAITING") {
          status = "WAITING";
        }
        const rowUser = approval ? approval.approverUserId : (ack?.acknowledgerUserId ?? null);
        const rowPos = approval ? approval.approverPositionId : (ack?.positionId ?? null);
        const decided = ["APPROVED", "REJECTED", "ACKNOWLEDGED"].includes(rowStatus);
        if (!decided) {
          assigneeUserId = rowUser;
          positionId = rowPos ?? positionId;
        } else {
          decidedBy = decidedBy ?? rowUser;
          if (!isPoolDef && !task) assigneeUserId = rowUser;
        }
        decidedAt = approval?.decidedAt ?? ack?.acknowledgedAt ?? decidedAt;
        comment = (approval ? approval.decisionComment : ack?.comment) ?? comment;
        since = row.assignedAt ?? since;
      }

      const pool = !assigneeUserId && (isPoolDef || task?.capabilityCode != null);
      return {
        sequence,
        action,
        label:
          def?.label ??
          task?.label ??
          (pool ? "HR confirmation" : action === "ACKNOWLEDGE" ? "Acknowledgement" : "Approval"),
        status,
        assigneeName: pool ? null : nameOf(assigneeUserId),
        assigneeTitle: pool ? null : titleOf(positionId),
        poolLabel: pool ? capabilityLabel(task?.capabilityCode ?? def?.capabilityCode ?? null) : null,
        routeSource: task?.routeSource ?? null,
        delegatedFromName:
          task?.originalAssigneeUserId && !task.escalatedAt ? nameOf(task.originalAssigneeUserId) : null,
        escalated: Boolean(task?.escalatedAt),
        decidedByName: decidedAt ? nameOf(decidedBy) : null,
        decidedAt: decidedAt?.toISOString() ?? null,
        comment,
        isOverride: task?.isOverride ?? false,
        overrideReason: input.canManageLeave ? (task?.overrideReason ?? null) : null,
        since: since?.toISOString() ?? null,
      };
    });

  const hidden = new Set(input.canManageLeave ? [] : ["SHADOW_COMPARED"]);
  const events: LeaveTimelineEvent[] = instance
    ? instance.events
        .filter((e) => !hidden.has(e.eventType) && e.eventType !== "SHADOW_COMPARED")
        .map((e) => {
          const data = (e.data ?? {}) as Record<string, unknown>;
          return {
            id: e.id,
            type: e.eventType,
            actorName: nameOf(e.actorUserId),
            at: e.createdAt.toISOString(),
            comment: e.comment,
            onBehalfOfName:
              typeof data.onBehalfOfUserId === "string" ? nameOf(data.onBehalfOfUserId) : null,
          };
        })
    : [
        {
          id: "submitted",
          type: "STARTED",
          actorName: nameOf(request.createdByUserId),
          at: (request.submittedAt ?? request.createdAt).toISOString(),
          comment: null,
          onBehalfOfName: null,
        },
      ];

  const comparison =
    input.canManageLeave && instance?.comparison
      ? (instance.comparison as unknown as RouteComparison)
      : null;

  const linkOf = (id: string | null | undefined) => {
    const r = id ? linked.find((x) => x.id === id) : null;
    return r ? { id: r.id, requestNumber: r.requestNumber } : null;
  };

  return {
    mode: instance?.mode ?? "LEGACY",
    steps,
    events,
    comparison: comparison
      ? { agrees: comparison.agrees, explained: comparison.explained, differences: comparison.differences }
      : null,
    resubmissionOf: linkOf(instance?.resubmissionOfSubjectId),
    resubmittedAs: linkOf(resubmittedAsInstance?.subjectId),
  };
}
