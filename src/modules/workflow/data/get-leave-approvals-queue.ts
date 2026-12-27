import { prisma } from "@/lib/prisma";
import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { listGovernedTasks } from "@/src/modules/governance/data/my-tasks";
import { CAPACITY_LABEL, type Capacity } from "@/src/modules/governance/lib/authority";
import { ACTION_LABEL, type StageAction } from "@/src/modules/governance/lib/model";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { parseLeaveCategoryPipelineSnapshot } from "@/src/modules/hr/lib/leave-category-pipeline";
import { isWithinDates } from "@/src/modules/workflow/lib/route-resolver";
import { LEAVE_SUBJECT_TYPE } from "@/src/modules/workflow/leave/leave-definitions";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";

export type ApprovalsQueueView = "mine" | "all";

export type ApprovalsQueueRow = {
  key: string;
  /** Null for an absence notice, which is not leave. */
  leaveRequestId: string | null;
  noticeId: string | null;
  href: string;
  requestNumber: string | null;
  employeeName: string;
  employeeNumber: string;
  leaveTypeName: string;
  startDate: string;
  /** Null when the last day of an absence is not known yet. */
  endDate: string | null;
  quantity: string | null;
  requestStatus: string;
  sequence: number;
  action: "APPROVE" | "ACKNOWLEDGE";
  stepLabel: string;
  /** Who it is with: a person, or a pool label. */
  withName: string;
  isPool: boolean;
  /** Why it is with the current viewer (mine view). */
  reason: "assigned" | "delegated" | "pool" | null;
  delegatedFromName: string | null;
  escalated: boolean;
  routeSource: string | null;
  since: string;
  waitingHours: number;
  overdue: boolean;
  /** Governance engine: what is asked, in what capacity, and why this officer. */
  governed?: { actionLabel: string; capacityLabel: string | null; why: string | null; held: boolean; /** Agreeing a change to approved leave, not the request itself. */ change: boolean; /** The viewer's own request: a stage only they can do. */ own?: boolean };
};

export type ApprovalsQueue = {
  view: ApprovalsQueueView;
  canSeeAll: boolean;
  rows: ApprovalsQueueRow[];
  counts: { mine: number; all: number | null; overdue: number };
  reminderAfterHours: number;
};

const AWAITING = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"] as const;

/**
 * One row per request whose current step is waiting. "Mine" is what the
 * viewer can act on now (assigned, delegated to them, or an HR pool they
 * belong to) — never their own requests. "All" (leave.manage only) is
 * every waiting step in the organisation.
 */
export async function getLeaveApprovalsQueue(view: ApprovalsQueueView): Promise<ApprovalsQueue> {
  const [user, capabilities] = await Promise.all([requireCurrentUser(), getUserCapabilities()]);
  const organizationId = user.organizationId;
  const permissions = capabilities?.permissions ?? [];
  const canSeeAll = permissions.includes("leave.manage");
  const effectiveView: ApprovalsQueueView = view === "all" && canSeeAll ? "all" : "mine";
  const settings = await getWorkflowEngineSettings(organizationId);
  const now = new Date();

  // Approved leave appears again while a change to it is waiting.
  const changed = await prisma.leaveChangeRequest.findMany({
    where: { organizationId, status: "PENDING" },
    select: { leaveRequestId: true },
  });
  const requests = await prisma.leaveRequest.findMany({
    where: {
      organizationId,
      OR: [{ status: { in: [...AWAITING] } }, { id: { in: changed.map((c) => c.leaveRequestId) } }],
      employee: staffOnlyEmployeeWhere(),
    },
    orderBy: { submittedAt: "asc" },
    select: {
      id: true,
      requestNumber: true,
      status: true,
      startDate: true,
      endDate: true,
      requestedQuantity: true,
      pipelineSnapshot: true,
      employeeId: true,
      employee: { select: { firstName: true, lastName: true, employeeNumber: true } },
      leaveTypeLabel: true,
      leaveType: { select: { name: true } },
      approvalSteps: { where: { status: "PENDING" }, orderBy: { stepNumber: "asc" } },
      acknowledgements: { where: { status: "PENDING" }, orderBy: { sequenceNumber: "asc" } },
    },
  });

  const [tasks, delegations] = await Promise.all([
    prisma.workflowTask.findMany({
      where: {
        status: "PENDING",
        instance: { subjectType: LEAVE_SUBJECT_TYPE, subjectId: { in: requests.map((r) => r.id) } },
      },
      select: {
        sequence: true,
        routeSource: true,
        escalatedAt: true,
        originalAssigneeUserId: true,
        instance: { select: { subjectId: true, mode: true } },
      },
    }),
    prisma.workflowDelegation.findMany({
      where: { organizationId, toUserId: user.id, revokedAt: null, kind: "DELEGATION", reference: null },
    }),
  ]);
  const activeDelegators = new Set(
    delegations
      .filter((d) => (d.workflowKey == null || d.workflowKey === "leave") && isWithinDates(now, d.startsOn, d.endsOn))
      .map((d) => d.fromUserId),
  );

  type Draft = Omit<ApprovalsQueueRow, "withName" | "delegatedFromName"> & {
    assigneeUserId: string | null;
    capabilityCode: string | null;
    originalAssigneeUserId: string | null;
  };
  const drafts: Draft[] = [];

  for (const r of requests) {
    const snapshot = parseLeaveCategoryPipelineSnapshot(r.pipelineSnapshot);
    const ack = r.status === "AWAITING_ACKNOWLEDGEMENT" ? r.acknowledgements[0] : undefined;
    const approval = !ack ? r.approvalSteps[0] : undefined;
    if (!ack && !approval) continue;
    const sequence = ack ? ack.sequenceNumber : approval!.stepNumber;
    const assigneeUserId = ack ? ack.acknowledgerUserId : approval!.approverUserId;
    const def = snapshot?.steps[sequence - 1];
    const capabilityCode = !assigneeUserId ? (def?.capabilityCode ?? "leave.manage") : null;
    const since = (ack ? ack.assignedAt : approval!.assignedAt) ?? now;
    const task =
      tasks.find((t) => t.instance.subjectId === r.id && t.sequence === sequence && t.instance.mode === "AUTHORITATIVE") ??
      tasks.find((t) => t.instance.subjectId === r.id && t.sequence === sequence);
    const authoritative = task?.instance.mode === "AUTHORITATIVE";
    const ownRequest = r.employeeId === user.employeeId;

    let reason: ApprovalsQueueRow["reason"] = null;
    if (!ownRequest) {
      if (assigneeUserId && assigneeUserId === user.id) reason = "assigned";
      else if (assigneeUserId && authoritative && activeDelegators.has(assigneeUserId)) reason = "delegated";
      else if (!assigneeUserId && capabilityCode && permissions.includes(capabilityCode)) reason = "pool";
    }
    if (effectiveView === "mine" && !reason) continue;

    const waitingHours = Math.max(0, (now.getTime() - since.getTime()) / 3_600_000);
    drafts.push({
      key: `${r.id}:${sequence}`,
      leaveRequestId: r.id,
      noticeId: null,
      href: `/people/leave/${r.id}`,
      requestNumber: r.requestNumber,
      employeeName: `${r.employee.firstName} ${r.employee.lastName}`,
      employeeNumber: r.employee.employeeNumber,
      leaveTypeName: leaveRequestTypeName(r),
      startDate: r.startDate.toISOString(),
      endDate: r.endDate.toISOString(),
      quantity: r.requestedQuantity.toString(),
      requestStatus: r.status,
      sequence,
      action: ack ? "ACKNOWLEDGE" : "APPROVE",
      stepLabel: def?.label ?? (capabilityCode ? "HR confirmation" : ack ? "Acknowledgement" : "Approval"),
      isPool: !assigneeUserId,
      reason,
      escalated: Boolean(task?.escalatedAt),
      routeSource: task?.routeSource ?? null,
      since: since.toISOString(),
      waitingHours,
      overdue: waitingHours >= settings.reminderAfterHours,
      assigneeUserId,
      capabilityCode,
      originalAssigneeUserId: task?.originalAssigneeUserId ?? null,
    });
  }

  const userIds = [
    ...new Set(
      drafts.flatMap((d) => [d.assigneeUserId, d.originalAssigneeUserId]).filter((id): id is string => Boolean(id)),
    ),
  ];
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, firstName: true, lastName: true },
  });
  const nameOf = (id: string | null) => {
    const u = id ? users.find((x) => x.id === id) : null;
    return u ? `${u.firstName} ${u.lastName}` : null;
  };

  const rows: ApprovalsQueueRow[] = drafts.map(
    ({ assigneeUserId, capabilityCode, originalAssigneeUserId, ...d }) => ({
      ...d,
      withName: assigneeUserId
        ? (nameOf(assigneeUserId) ?? "Unknown user")
        : capabilityCode === "leave.manage"
          ? "HR (leave managers)"
          : `Holders of ${capabilityCode}`,
      delegatedFromName:
        d.reason === "delegated"
          ? nameOf(assigneeUserId)
          : originalAssigneeUserId && !d.escalated
            ? nameOf(originalAssigneeUserId)
            : null,
    }),
  );

  // Requests on the governance engine carry their own tasks.
  const notices = await prisma.absenceNotice.findMany({
    where: { organizationId, status: "PENDING" },
    select: { id: true, startDate: true, lastDate: true, employee: { select: { firstName: true, lastName: true, employeeNumber: true } } },
  });
  const governed = await listGovernedTasks(
    { userId: user.id, organizationId, permissions },
    effectiveView,
    [...requests.map((r) => r.id), ...notices.map((n) => n.id)],
  );
  const governedNames = await prisma.user.findMany({
    where: { id: { in: governed.flatMap((t) => t.assigneeUserId ?? []) } },
    select: { id: true, firstName: true, lastName: true },
  });
  for (const t of governed) {
    const r = requests.find((x) => x.id === t.leaveRequestId);
    const n = r ? undefined : notices.find((x) => x.id === t.subjectId);
    const about = r ?? n;
    if (!about) continue;
    const holder = governedNames.find((u) => u.id === t.assigneeUserId);
    const waitingHours = Math.max(0, (now.getTime() - t.since.getTime()) / 3_600_000);
    const capacity: Capacity = t.mine === "cover" ? "TEMPORARY" : (t.capacity as Capacity);
    rows.push({
      key: t.taskId,
      leaveRequestId: r?.id ?? null,
      noticeId: n?.id ?? null,
      href: r ? `/people/leave/${r.id}` : `/people/leave/absences/${n!.id}`,
      requestNumber: r?.requestNumber ?? null,
      employeeName: `${about.employee.firstName} ${about.employee.lastName}`,
      employeeNumber: about.employee.employeeNumber,
      leaveTypeName: (r ? leaveRequestTypeName(r) : null) ?? "Absence notice",
      startDate: about.startDate.toISOString(),
      endDate: (r ? r.endDate : n!.lastDate)?.toISOString() ?? null,
      quantity: r?.requestedQuantity.toString() ?? null,
      requestStatus: r?.status ?? "PENDING",
      sequence: t.sequence,
      action: t.action === "ACKNOWLEDGE" ? "ACKNOWLEDGE" : "APPROVE",
      stepLabel: t.changeLabel ? `${t.changeLabel}: ${t.stageName}` : t.stageName,
      withName: t.held
        ? "On hold: no eligible officer"
        : holder
          ? `${holder.firstName} ${holder.lastName}`
          : t.capabilityCode === "leave.manage"
            ? "HR (leave managers)"
            : `Holders of ${t.capabilityCode}`,
      isPool: !t.assigneeUserId,
      reason: t.mine === "cover" ? "delegated" : t.mine,
      delegatedFromName:
        t.mine === "cover" && holder ? `${holder.firstName} ${holder.lastName}` : t.onBehalfOfName,
      escalated: t.escalated,
      routeSource: null,
      since: t.since.toISOString(),
      waitingHours,
      overdue: waitingHours >= settings.reminderAfterHours,
      governed: {
        actionLabel: ACTION_LABEL[t.action as StageAction] ?? t.action,
        capacityLabel: capacity === "PRIMARY" ? null : (CAPACITY_LABEL[capacity] ?? null),
        why: t.why,
        held: t.held,
        change: t.changeLabel !== null,
        own: r != null && r.employeeId === user.employeeId,
      },
    });
  }
  rows.sort((a, b) => a.since.localeCompare(b.since));

  const mineCount =
    effectiveView === "mine" ? rows.length : rows.filter((r) => r.reason !== null).length;
  return {
    view: effectiveView,
    canSeeAll,
    rows,
    counts: {
      mine: mineCount,
      all: canSeeAll && effectiveView === "all" ? rows.length : null,
      overdue: rows.filter((r) => r.overdue).length,
    },
    reminderAfterHours: settings.reminderAfterHours,
  };
}
