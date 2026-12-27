import { probationDecisionHref } from "@/src/modules/hr/lib/probation-decision";
import { todayIsoDate } from "@/src/lib/today";
import { getRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { listApprovalsFor } from "@/src/modules/registry/services/registry-requisitions";
import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { canApprovePayroll } from "@/src/modules/auth/lib/capability-check";
import { listFields } from "@/src/core/dashboard/get-needs-you-actions";
import {
  getHomeContractsExpiring,
  getHomeExpiringDocuments,
  getHomePersonalChanges,
  getHomeProbationsEnding,
  getHomeStockRequests,
  getHomeViewer,
  getOwnExpiringDocuments,
} from "@/src/core/dashboard/home-lists";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { listAnnouncementsForReader } from "@/src/modules/communication/announcements/data/get-announcements";
import { getExpensesPage } from "@/src/modules/expenses/data/get-expenses";
import { getMyAppraisals } from "@/src/modules/appraisals/data/get-appraisals";
import { listWorkflowTodos } from "@/src/modules/governance/data/workflow-todos";
import { ACTION_LABEL, TODO_ACTIONS } from "@/src/modules/appraisals/lib/appraisal-flow";
import { askLabel } from "@/src/modules/signoff/lib/policy-modes";
import { getSignOffPage, listPolicyDuties } from "@/src/modules/signoff/data/get-sign-off";
import { deskInboxItems } from "@/src/modules/communication/helpdesk/data/desk-inbox-items";
import {
  applyInboxState,
  countInbox,
  dedupeInboxItems,
  type InboxCounts,
  type InboxItem,
} from "@/src/modules/communication/inbox/lib/inbox-types";
import { listWaitingChangeSets } from "@/src/modules/governance/data/change-sets";
import { listWaitingWorkflows, PUBLISH } from "@/src/modules/governance/services/workflow-review";
import { changeSetHref } from "@/src/modules/governance/lib/change-set";
import { listWaitingJobChanges } from "@/src/modules/hr/data/get-job-changes";
import { listDutyTodos } from "@/src/modules/hr/data/get-duty-sign-offs";
import { DUTY_TITLE, dutyName } from "@/src/modules/hr/lib/duty-sign-off";
import { documentInSentence, expiringListHref, renewHref, runsOut } from "@/src/modules/hr/lib/document-expiry";
import { listMyProbationReviews } from "@/src/modules/hr/data/get-probation-plan";
import { getMyLifecycleTasks, type MyLifecycleTask } from "@/src/modules/hr/data/get-my-lifecycle-tasks";
import { lifecycleItemKey } from "@/src/modules/hr/lib/lifecycle-task-links";
import { asksSomething } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { listPayrollToSettle } from "@/src/modules/payroll/data/get-back-pay";
import { listFinalPayTodos } from "@/src/modules/payroll/data/get-final-pay";
import { payRunPreparers } from "@/src/modules/approvals/services/payroll-approval-guard";
import { LEAVE_SUBJECT_TYPE } from "@/src/modules/workflow/leave/leave-definitions";
import { getLeaveApprovalsQueue } from "@/src/modules/workflow/data/get-leave-approvals-queue";

const DONE_WINDOW_DAYS = 60;
const AWAITING = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"] as const;
const ACH_AWAITING = ["PENDING_APPROVAL", "READY_FOR_APPROVAL"] as const;

function dateRange(start: Date | string, end: Date | string): string {
  const a = formatDisplayDate(start);
  const b = formatDisplayDate(end);
  return a === b ? a : `${a} – ${b}`;
}

function inDays(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 0) return `${Math.abs(days)} day${days === -1 ? "" : "s"} ago`;
  return `in ${days} days`;
}

function userName(u: { firstName: string; lastName: string } | null | undefined): string | null {
  return u ? `${u.firstName} ${u.lastName}` : null;
}

/** Leave waiting on the viewer (shadow and authoritative engine modes). */
async function leaveToDo(): Promise<InboxItem[]> {
  const queue = await getLeaveApprovalsQueue("mine");
  return queue.rows.map((row) => ({
    key: row.governed ? `leave-task:${row.key}` : `leave:${row.leaveRequestId}:${row.sequence}`,
    type: "leave",
    tab: "todo",
    title: row.governed?.own ? `Your ${row.noticeId ? "absence" : "leave"}` : `${row.noticeId ? "Absence" : "Leave"} · ${row.employeeName}`,
    heading: row.noticeId ? undefined : row.governed?.own ? "Your leave" : `${row.employeeName}'s leave`,
    personName: row.employeeName,
    subtitle: `${row.leaveTypeName} · ${row.endDate ? dateRange(row.startDate, row.endDate) : `from ${formatDisplayDate(row.startDate)}`} · ${row.stepLabel}`,
    at: row.since,
    href: row.href,
    urgency: row.overdue ? "high" : "medium",
    badge: row.overdue
      ? { label: "Overdue", tone: "warning" }
      : row.action === "ACKNOWLEDGE"
        ? { label: "Acknowledge", tone: "info" }
        : row.reason === "delegated" || row.delegatedFromName
          ? { label: row.delegatedFromName ? `For ${row.delegatedFromName}` : "Delegated", tone: "info" }
          : row.reason === "pool"
            ? { label: "HR pool", tone: "secondary" }
            : null,
    unread: true,
    canMarkDone: false,
    ref: {
      ...(row.noticeId ? { noticeId: row.noticeId } : { leaveRequestId: row.leaveRequestId! }),
      sequence: String(row.sequence),
      reason: row.reason ?? "",
      // With the viewer on someone else's behalf (Home counts these apart).
      ...(row.reason === "delegated" || row.delegatedFromName ? { delegated: "1" } : {}),
    },
  }));
}

/** Own leave still with someone, and leave the viewer decided that is still moving. */
async function leaveWaitingAndDone(userId: string, employeeId: string | null, organizationId: string): Promise<InboxItem[]> {
  const since = new Date(Date.now() - DONE_WINDOW_DAYS * 86_400_000);
  const [own, decidedSteps, decidedAcks, decidedTasks] = await Promise.all([
    employeeId
      ? prisma.leaveRequest.findMany({
          where: { organizationId, employeeId, status: { in: [...AWAITING] } },
          select: {
            id: true,
            startDate: true,
            endDate: true,
            submittedAt: true,
            createdAt: true,
            leaveType: { select: { name: true } },
            approvalSteps: {
              where: { status: "PENDING" },
              orderBy: { stepNumber: "asc" },
              take: 1,
              select: { approverUser: { select: { firstName: true, lastName: true } } },
            },
            acknowledgements: {
              where: { status: "PENDING" },
              orderBy: { sequenceNumber: "asc" },
              take: 1,
              select: { acknowledgerUser: { select: { firstName: true, lastName: true } } },
            },
          },
        })
      : Promise.resolve([]),
    prisma.leaveApprovalStep.findMany({
      where: {
        approverUserId: userId,
        decidedAt: { gte: since },
        leaveRequest: { organizationId, employee: staffOnlyEmployeeWhere() },
      },
      select: { leaveRequestId: true, stepNumber: true, status: true, decidedAt: true },
    }),
    prisma.leaveRequestAcknowledgement.findMany({
      where: {
        acknowledgerUserId: userId,
        acknowledgedAt: { gte: since },
        leaveRequest: { organizationId, employee: staffOnlyEmployeeWhere() },
      },
      select: { leaveRequestId: true, sequenceNumber: true, status: true, acknowledgedAt: true },
    }),
    // Engine tasks the viewer decided (covers HR-pool steps and delegates).
    prisma.workflowTask.findMany({
      where: {
        decidedByUserId: userId,
        decidedAt: { gte: since },
        instance: { organizationId, subjectType: LEAVE_SUBJECT_TYPE },
      },
      select: { sequence: true, action: true, status: true, decidedAt: true, instance: { select: { subjectId: true } } },
    }),
  ]);

  // Requests on the governance engine: the officer their own task names.
  const ownTasks = await prisma.workflowTask.findMany({
    where: {
      status: { in: ["PENDING", "HELD"] },
      instance: { organizationId, engineVersion: 2, subjectType: LEAVE_SUBJECT_TYPE, subjectId: { in: own.map((r) => r.id) } },
    },
    select: { assigneeUserId: true, instance: { select: { subjectId: true } } },
  });
  const officers = await prisma.user.findMany({
    where: { id: { in: ownTasks.flatMap((t) => t.assigneeUserId ?? []) } },
    select: { id: true, firstName: true, lastName: true },
  });

  const items: InboxItem[] = [];
  for (const r of own) {
    const task = ownTasks.find((t) => t.instance.subjectId === r.id);
    const withName =
      userName(officers.find((u) => u.id === task?.assigneeUserId)) ??
      userName(r.acknowledgements[0]?.acknowledgerUser) ??
      userName(r.approvalSteps[0]?.approverUser) ??
      "HR";
    items.push({
      key: `leave-own:${r.id}`,
      type: "leave",
      tab: "waiting",
      title: `Your leave · ${r.leaveType.name}`,
      subtitle: `${dateRange(r.startDate, r.endDate)} · with ${withName}`,
      at: (r.submittedAt ?? r.createdAt).toISOString(),
      href: `/people/leave/${r.id}`,
      urgency: "low",
      badge: { label: `With ${withName}`, tone: "info" },
      unread: false,
      canMarkDone: false,
      ref: { leaveRequestId: r.id },
    });
  }

  // One row per request the viewer decided; latest decision wins.
  const decided = new Map<string, { at: Date; status: string }>();
  const note = (id: string, at: Date | null, status: string) => {
    if (!at) return;
    const prev = decided.get(id);
    if (!prev || prev.at < at) decided.set(id, { at, status });
  };
  for (const s of decidedSteps) note(s.leaveRequestId, s.decidedAt, s.status);
  for (const a of decidedAcks) note(a.leaveRequestId, a.acknowledgedAt, "ACKNOWLEDGED");
  for (const t of decidedTasks) note(t.instance.subjectId, t.decidedAt, t.status === "COMPLETED" && t.action !== "APPROVE" ? "ACKNOWLEDGED" : t.status);

  if (decided.size > 0) {
    const requests = await prisma.leaveRequest.findMany({
      where: {
        id: { in: [...decided.keys()] },
        organizationId,
        employee: staffOnlyEmployeeWhere(),
      },
      select: {
        id: true,
        status: true,
        startDate: true,
        endDate: true,
        employeeId: true,
        leaveType: { select: { name: true } },
        employee: { select: { firstName: true, lastName: true } },
      },
    });
    for (const r of requests) {
      if (r.employeeId === employeeId) continue;
      const d = decided.get(r.id)!;
      const stillMoving = (AWAITING as readonly string[]).includes(r.status);
      const outcome =
        d.status === "REJECTED" ? "Rejected" : d.status === "RETURNED" ? "Returned" : d.status === "ACKNOWLEDGED" ? "Acknowledged" : "Approved";
      items.push({
        key: `leave-decided:${r.id}`,
        type: "leave",
        tab: stillMoving ? "waiting" : "done",
        title: `Leave · ${r.employee.firstName} ${r.employee.lastName}`,
        subtitle: `${r.leaveType.name} · ${dateRange(r.startDate, r.endDate)} · ${outcome} by you`,
        at: d.at.toISOString(),
        href: `/people/leave/${r.id}`,
        urgency: "low",
        badge: stillMoving
          ? { label: "Next step with others", tone: "info" }
          : { label: outcome, tone: outcome === "Rejected" ? "destructive" : outcome === "Returned" ? "warning" : "success" },
        unread: false,
        canMarkDone: false,
        ref: { leaveRequestId: r.id },
      });
    }
  }
  return items;
}

/**
 * Pay runs and ACH batches: read-only links. Approval stays on the pay-run
 * pages with its two-person check (preparer ≠ approver) and step-up MFA.
 */
async function payrollItems(userId: string, organizationId: string, permissions: string[]): Promise<InboxItem[]> {
  const canApproveRuns = canApprovePayroll(permissions, "payroll.pay_runs.approve");
  const canApproveBatches = canApprovePayroll(permissions, "payroll.payment_batches.approve");
  const canPrepare = permissions.includes("payroll.manage");
  if (!canApproveRuns && !canApproveBatches && !canPrepare) return [];
  const since = new Date(Date.now() - DONE_WINDOW_DAYS * 86_400_000);

  const [draftRuns, approvedRuns, batches, approvedBatches] = await Promise.all([
    prisma.payRun.findMany({
      where: { organizationId, status: "DRAFT", approvedAt: null, employeeCount: { gt: 0 } },
      select: {
        id: true,
        runNumber: true,
        createdById: true,
        updatedAt: true,
        employeeCount: true,
        payrollPeriod: { select: { name: true } },
        createdBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
    }),
    prisma.payRun.findMany({
      where: { organizationId, approvedById: userId, approvedAt: { gte: since } },
      select: { id: true, runNumber: true, approvedAt: true, status: true, payrollPeriod: { select: { name: true } } },
      take: 20,
    }),
    prisma.achPaymentBatch.findMany({
      where: { organizationId, status: { in: [...ACH_AWAITING] } },
      select: {
        id: true,
        payRunId: true,
        batchNumber: true,
        detailCount: true,
        controlTotalAmount: true,
        preparedByUserId: true,
        preparedAt: true,
        createdAt: true,
        preparedByUser: { select: { firstName: true, lastName: true } },
      },
      take: 20,
    }),
    prisma.achPaymentBatch.findMany({
      where: { organizationId, approvedByUserId: userId, approvedAt: { gte: since } },
      select: { id: true, payRunId: true, batchNumber: true, approvedAt: true },
      take: 20,
    }),
  ]);

  const items: InboxItem[] = [];
  // Pay engine: "mine" means this person prepared the run (created it,
  // calculated it or changed its lines), the same rule Approve uses.
  const preparersByRun = new Map(
    await Promise.all(draftRuns.map(async (run) => [run.id, await payRunPreparers(run)] as const)),
  );
  for (const run of draftRuns) {
    const mine = preparersByRun.get(run.id)?.includes(userId) ?? false;
    if (!mine && !canApproveRuns) continue;
    items.push({
      key: `payrun:${run.id}`,
      type: "payrun",
      tab: mine ? "waiting" : "todo",
      title: `Pay run · ${run.payrollPeriod.name}`,
      subtitle: mine
        ? `${run.runNumber} · ${run.employeeCount} people · waiting for a second person to approve`
        : `${run.runNumber} · ${run.employeeCount} people · prepared by ${userName(run.createdBy) ?? "payroll"}`,
      at: run.updatedAt.toISOString(),
      href: `/payroll/runs/${run.id}`,
      urgency: "medium",
      badge: mine ? { label: "Awaiting approver", tone: "info" } : { label: "Ready for review", tone: "warning" },
      unread: true,
      canMarkDone: false,
      ref: { payRunId: run.id },
    });
  }
  for (const run of approvedRuns) {
    items.push({
      key: `payrun-approved:${run.id}`,
      type: "payrun",
      tab: "done",
      title: `Pay run · ${run.payrollPeriod.name}`,
      subtitle: `${run.runNumber} · approved by you`,
      at: run.approvedAt!.toISOString(),
      href: `/payroll/runs/${run.id}`,
      urgency: "low",
      badge: { label: "Approved", tone: "success" },
      unread: false,
      canMarkDone: false,
      ref: { payRunId: run.id },
    });
  }
  for (const batch of batches) {
    const mine = batch.preparedByUserId === userId;
    if (!mine && !canApproveBatches) continue;
    items.push({
      key: `ach:${batch.id}`,
      type: "ach",
      tab: mine ? "waiting" : "todo",
      title: `Payment batch · ${batch.batchNumber}`,
      subtitle: `${batch.detailCount} payments · ${batch.controlTotalAmount.toFixed(2)} · ${
        mine ? "waiting for a second person to approve" : `prepared by ${userName(batch.preparedByUser) ?? "payroll"}`
      }`,
      at: (batch.preparedAt ?? batch.createdAt).toISOString(),
      href: `/payroll/runs/${batch.payRunId}/payments/${batch.id}`,
      urgency: "high",
      badge: mine ? { label: "Awaiting approver", tone: "info" } : { label: "Second approval", tone: "warning" },
      unread: true,
      canMarkDone: false,
      ref: { batchId: batch.id, payRunId: batch.payRunId },
    });
  }
  for (const batch of approvedBatches) {
    items.push({
      key: `ach-approved:${batch.id}`,
      type: "ach",
      tab: "done",
      title: `Payment batch · ${batch.batchNumber}`,
      subtitle: "Approved by you",
      at: batch.approvedAt!.toISOString(),
      href: `/payroll/runs/${batch.payRunId}/payments/${batch.id}`,
      urgency: "low",
      badge: { label: "Approved", tone: "success" },
      unread: false,
      canMarkDone: false,
      ref: { batchId: batch.id, payRunId: batch.payRunId },
    });
  }
  return items;
}

/** Contract and probation reminders that exist today (same rules as "Needs you"). */
async function reminderItems(): Promise<InboxItem[]> {
  const viewer = await getHomeViewer();
  if (!viewer?.canViewContracts) return [];
  const [contractsExpiring, probationsEnding, probationWarningDays] = await Promise.all([
    getHomeContractsExpiring(),
    getHomeProbationsEnding(),
    getProbationWarningDays(viewer.organizationId),
  ]);
  const items: InboxItem[] = [];
  for (const c of contractsExpiring) {
    items.push({
      key: `contract:${c.id}:${c.endDate}`,
      type: "contract",
      tab: "todo",
      title: `Contract ending · ${c.employeeName}`,
      heading: `${c.employeeName}'s contract`,
      personName: c.employeeName,
      subtitle: `${c.positionTitle} · ends ${formatDisplayDate(c.endDate)}`,
      at: todayIsoDate() + "T00:00:00.000Z",
      href: `/people/employees/${c.employeeId}/contracts/${c.id}`,
      urgency: c.daysUntilExpiry <= 30 ? "high" : "medium",
      badge: { label: c.daysUntilExpiry < 0 ? `Ended ${inDays(c.daysUntilExpiry)}` : `Ends ${inDays(c.daysUntilExpiry)}`, tone: c.daysUntilExpiry <= 30 ? "warning" : "secondary" },
      unread: true,
      canMarkDone: true,
      ref: { contractId: c.id, employeeId: c.employeeId },
    });
  }
  for (const p of probationsEnding) {
    if (p.daysUntilEnd > probationWarningDays) continue;
    items.push({
      key: `probation:${p.id}:${p.probationEndDate}`,
      type: "probation",
      tab: "todo",
      title: `Probation · ${p.employeeName}`,
      heading: `${p.employeeName}'s probation`,
      personName: p.employeeName,
      subtitle: `${p.positionTitle} · ${p.daysUntilEnd < 0 ? "ended" : "ends"} ${formatDisplayDate(p.probationEndDate)} · confirm, extend or end`,
      at: todayIsoDate() + "T00:00:00.000Z",
      href: viewer.canDecideProbation
        ? probationDecisionHref(p.employeeId, p.id)
        : `/people/employees/${p.employeeId}/contracts/${p.id}`,
      urgency: p.daysUntilEnd <= 7 ? "high" : "medium",
      badge: { label: `${p.daysUntilEnd < 0 ? "Ended" : "Ends"} ${inDays(p.daysUntilEnd)}`, tone: p.daysUntilEnd <= 7 ? "warning" : "secondary" },
      unread: true,
      canMarkDone: true,
      ref: { contractId: p.id, employeeId: p.employeeId },
    });
  }
  return items;
}

/** Documents run out or running out: the person's own, and everyone's for HR. */
async function documentItems(): Promise<InboxItem[]> {
  const [own, all] = await Promise.all([getOwnExpiringDocuments(), getHomeExpiringDocuments()]);
  const mine = new Set(own.map((d) => d.id));
  return [...own, ...all.filter((d) => !mine.has(d.id))].map((d) => {
    const isOwn = mine.has(d.id);
    const name = documentInSentence(d.name);
    const late = d.daysLeft < 0;
    return {
      key: `document:${d.kind}:${d.id}:${d.expiryDate}`,
      type: "document" as const,
      tab: "todo" as const,
      title: isOwn ? `Your ${name} ${runsOut(d.daysLeft)}` : `Document · ${d.employeeName}`,
      heading: isOwn ? `Your ${name}` : `${d.employeeName}'s ${name}`,
      personName: isOwn ? undefined : d.employeeName,
      subtitle: [isOwn ? null : d.positionTitle, `${late ? "ran out" : "runs out"} ${formatDisplayDate(d.expiryDate)}`, "add the new one"].filter(Boolean).join(" · "),
      at: todayIsoDate() + "T00:00:00.000Z",
      href: isOwn ? renewHref(d.kind, d.id) : expiringListHref(d.kind, d.id),
      urgency: d.daysLeft <= 7 ? ("high" as const) : ("medium" as const),
      badge: { label: `${late ? "Ran out" : "Runs out"} ${inDays(d.daysLeft)}`, tone: d.daysLeft <= 7 ? ("warning" as const) : ("secondary" as const) },
      unread: true,
      canMarkDone: true,
      ref: { documentId: d.id, employeeId: d.employeeId },
    };
  });
}

/** Personal details changes and stock requests to decide: the same ones Home lists. */
async function requestItems(): Promise<InboxItem[]> {
  const [personalChanges, stockRequests] = await Promise.all([getHomePersonalChanges(), getHomeStockRequests()]);
  const today = todayIsoDate();
  const changes = personalChanges.map((change) => ({
    key: `change:${change.id}`,
    type: "change" as const,
    tab: "todo" as const,
    title: `Details change · ${change.employeeName}`,
    heading: `${change.employeeName}'s details`,
    personName: change.employeeName,
    subtitle: listFields(change.fields),
    at: change.createdAt,
    href: "/people/change-requests",
    urgency: "medium" as const,
    badge: null,
    unread: true,
    canMarkDone: false,
    ref: { changeRequestId: change.id, employeeId: change.employeeId },
  }));
  const stock = stockRequests.toDecide.map((request) => {
    const late = request.neededBy !== null && request.neededBy <= today;
    return {
      key: `stock:${request.id}`,
      type: "stock" as const,
      tab: "todo" as const,
      title: `Stock request · ${request.forName}`,
      heading: `${request.forName}'s stock request`,
      personName: request.forName,
      subtitle: `${request.items}${request.neededBy ? ` · needed by ${formatDisplayDate(request.neededBy)}` : ""}`,
      at: request.createdAt,
      href: `/assets/inventory/requests/${request.id}`,
      urgency: late ? ("high" as const) : ("medium" as const),
      badge: late ? { label: request.neededBy === today ? "Needed today" : "Overdue", tone: "warning" as const } : null,
      unread: true,
      canMarkDone: false,
      ref: { stockRequestId: request.id, employeeId: request.employeeId },
    };
  });
  return [...changes, ...stock];
}

async function announcementItems(userId: string, organizationId: string): Promise<InboxItem[]> {
  const list = await listAnnouncementsForReader(userId, organizationId);
  return list
    .filter((a) => a.requiresAcknowledgement)
    .map((a) => ({
      key: `announcement:${a.id}`,
      type: "announcement" as const,
      tab: a.acknowledged ? ("done" as const) : ("todo" as const),
      title: `Announcement · ${a.title}`,
      subtitle: a.acknowledged
        ? "You acknowledged this"
        : a.acknowledgeBy
          ? `Acknowledge by ${formatDisplayDate(a.acknowledgeBy)}`
          : "Please read and acknowledge",
      at: a.publishedAt,
      href: `/announcements/${a.id}`,
      urgency: a.acknowledged ? ("low" as const) : ("medium" as const),
      badge: a.acknowledged
        ? { label: "Acknowledged", tone: "success" as const }
        : a.reacknowledge
          ? { label: "Changed · acknowledge again", tone: "warning" as const }
          : { label: "Acknowledge", tone: "info" as const },
      unread: true,
      canMarkDone: false,
      ref: { announcementId: a.id },
    }));
}

/** Expense claims waiting for the viewer's approval. */
async function expenseItems(): Promise<InboxItem[]> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return [];
  const page = await getExpensesPage(capabilities);
  if (!page) return [];
  return page.toApprove.map((claim) => ({
    key: `expense:${claim.id}`,
    type: "expense" as const,
    tab: "todo" as const,
    title: `Expense claim · ${claim.employeeName}`,
    subtitle: `${claim.claimNumber} · ${claim.categoryName} · ${claim.amount.toFixed(2)} · ${claim.description}`,
    at: claim.submittedAt,
    href: `/expenses/${claim.id}`,
    urgency: "medium" as const,
    badge: { label: "Approve", tone: "info" as const },
    unread: true,
    canMarkDone: false,
    ref: { claimId: claim.id },
  }));
}

/** Policies and contracts waiting for the viewer's signature (and contracts to sign for the organisation). */
async function signatureItems(): Promise<InboxItem[]> {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return [];
  const page = await getSignOffPage(capabilities);
  if (!page) return [];
  const { organizationId } = await requireCurrentUser();
  const duties: InboxItem[] = (await listPolicyDuties(organizationId, capabilities)).map((d) => ({
    key: `policy-${d.kind}:${d.id}`,
    type: "signature" as const,
    tab: "todo" as const,
    title: d.kind === "question" ? `Question about a policy · ${d.name}` : `Policy to check · ${d.name}`,
    subtitle: d.title,
    at: d.at,
    href: `/announcements/policies/${d.policyId}`,
    urgency: "medium" as const,
    badge: { label: d.kind === "question" ? "Answer" : "Check", tone: "info" as const },
    unread: true,
    canMarkDone: false,
    ref: { policyId: d.policyId },
  }));
  const today = todayIsoDate() + "T00:00:00.000Z";
  const mine: InboxItem[] = page.waiting.filter((item) => !item.optional).map((item) => ({
    key: `sign:${item.kind}:${item.id}`,
    type: "signature" as const,
    tab: item.asked ? ("waiting" as const) : ("todo" as const),
    title: item.kind === "policy" ? `Policy · ${item.title}` : item.title,
    subtitle: item.asked ? "You asked a question and wait for the answer" : item.signBy ? `${askLabel(item.mode)} by ${formatDisplayDate(item.signBy)}` : askLabel(item.mode),
    at: today,
    href: item.kind === "policy" ? item.href : "/me/contracts",
    urgency: item.state === "overdue" ? ("high" as const) : ("medium" as const),
    badge: item.state === "overdue" ? { label: "Overdue", tone: "warning" as const } : { label: item.mode === "SIGN" ? "Sign" : "Read", tone: "info" as const },
    unread: true,
    canMarkDone: false,
    ref: { [item.kind === "policy" ? "policyId" : "contractId"]: item.id },
  }));
  const forOrganisation: InboxItem[] = page.contracts
    .filter((c) => !c.orgSignedAt)
    .map((c) => ({
      key: `sign:org:${c.id}`,
      type: "signature" as const,
      tab: "todo" as const,
      title: `Contract to sign for the organisation · ${c.employeeName}`,
      subtitle: `${c.jobTitle}${c.contractNumber ? ` · ${c.contractNumber}` : ""}`,
      at: today,
      href: "/contracts",
      urgency: "medium" as const,
      badge: { label: "Sign", tone: "info" as const },
      unread: true,
      canMarkDone: false,
      ref: { contractId: c.id, employeeId: c.employeeId },
    }));
  return [...duties, ...mine, ...forOrganisation];
}

/** Salaries nobody has entered, and months owed because one came late. No amounts. */
async function salaryItems(organizationId: string, permissions: readonly string[]): Promise<InboxItem[]> {
  if (!permissions.includes("payroll.manage")) return [];
  return (await listPayrollToSettle(organizationId)).map((item) => ({
    key: `salary:${item.what}:${item.employeeId}`,
    type: "salary" as const,
    tab: "todo" as const,
    title: `${item.what === "SALARY" ? "Salary needed" : "Back pay to settle"} · ${item.name}`,
    subtitle: item.what === "SALARY" ? `${item.number} · They can't be paid until it is entered` : `${item.number} · ${item.months} ${item.months === 1 ? "month" : "months"}`,
    at: item.at.toISOString(),
    href: `/payroll/employees/${item.employeeId}#${item.what === "SALARY" ? "salary" : "back-pay"}`,
    urgency: "medium" as const,
    badge: { label: item.what === "SALARY" ? "Enter" : "Settle", tone: "warning" as const },
    unread: true,
    canMarkDone: false,
    ref: { employeeId: item.employeeId },
  }));
}

/** Final pay to decide, to approve, or sent and waiting. No amounts. */
async function finalPayItems(organizationId: string, reader: Parameters<typeof listFinalPayTodos>[1]): Promise<InboxItem[]> {
  const today = todayIsoDate();
  return (await listFinalPayTodos(organizationId, reader)).map((row) => ({
    key: `finalpay:${row.caseId}:${row.ask}`,
    type: "finalpay" as const,
    tab: row.ask === "WAITING" ? ("waiting" as const) : ("todo" as const),
    title: `Final pay · ${row.name}`,
    heading: `${row.name}'s final pay`,
    personName: row.name,
    subtitle: `Last day ${formatDisplayDate(row.lastDay)}${row.sentBy && row.ask === "APPROVE" ? ` · sent by ${row.sentBy}` : ""}${row.returned ? " · sent back to change" : ""}`,
    at: row.at,
    href: `/payroll/final-pay/${row.caseId}`,
    urgency: row.ask !== "WAITING" && (row.returned || row.lastDay < today) ? ("high" as const) : ("medium" as const),
    badge: row.ask === "WAITING" ? { label: "Awaiting approver", tone: "info" as const } : { label: row.ask === "APPROVE" ? "Approve" : "Decide", tone: "warning" as const },
    unread: true,
    canMarkDone: false,
    ref: { caseId: row.caseId, employeeId: row.employeeId, ...(row.taskId ? { taskId: row.taskId } : {}) },
  }));
}

/** A change of position to approve, or one that could not take effect. */
async function reportingChangeItems(organizationId: string, user: { id: string }, permissions: readonly string[]): Promise<InboxItem[]> {
  if (!permissions.includes("people.manage")) return [];
  return (await listWaitingChangeSets(organizationId, { userId: user.id })).map((c) => ({
    key: `structure:${c.id}:${c.stopped ? "STOPPED" : "SUBMITTED"}`,
    type: "structure" as const,
    tab: c.waitingOnOthers ? ("waiting" as const) : ("todo" as const),
    title: c.title,
    subtitle: `${c.count} ${c.count === 1 ? "position" : "positions"} · from ${formatDisplayDate(c.on)}`,
    at: c.at.toISOString(),
    href: changeSetHref(c.id),
    urgency: c.stopped || c.on <= todayIsoDate() ? ("high" as const) : ("medium" as const),
    badge: c.stopped ? { label: "Could not take effect", tone: "destructive" as const } : c.waitingOnOthers ? { label: "With HR", tone: "secondary" as const } : { label: "Approve", tone: "warning" as const },
    unread: true,
    canMarkDone: false,
    ref: { changeSetId: c.id },
  }));
}

/** Workflow versions waiting for a second person, for those who may publish. */
async function workflowItems(organizationId: string, user: { id: string }, permissions: readonly string[]): Promise<InboxItem[]> {
  if (!permissions.includes(PUBLISH)) return [];
  return (await listWaitingWorkflows(organizationId, user.id)).map((w) => ({
    key: `workflow:${w.id}`,
    type: "workflow" as const,
    tab: w.waitingOnOthers ? ("waiting" as const) : ("todo" as const),
    title: w.name,
    subtitle: [`Version ${w.version}`, w.people == null ? null : w.people === 0 ? "no route changes" : `changes routes for ${w.people} ${w.people === 1 ? "person" : "people"}`, w.from ? `from ${formatDisplayDate(w.from)}` : null].filter(Boolean).join(" · "),
    at: w.at.toISOString(),
    href: w.href,
    urgency: "medium" as const,
    badge: w.waitingOnOthers ? { label: "Being checked", tone: "secondary" as const } : { label: "Approve", tone: "warning" as const },
    unread: true,
    canMarkDone: false,
    ref: { workflowVersionId: w.id },
  }));
}

async function jobChangeItems(organizationId: string, user: { id: string; employeeId: string | null }, permissions: readonly string[]): Promise<InboxItem[]> {
  if (!permissions.includes("people.manage")) return [];
  return (await listWaitingJobChanges(organizationId, { userId: user.id, employeeId: user.employeeId })).map((c) => ({
    key: `jobchange:${c.id}:${c.status}`,
    type: "jobchange" as const,
    tab: c.mine ? ("waiting" as const) : ("todo" as const),
    title: `${c.kind} · ${c.name}`,
    subtitle: `${c.number} · ${c.place} · from ${formatDisplayDate(c.from)}`,
    at: c.at.toISOString(),
    href: `/people/employees/${c.employeeId}/job-changes/${c.id}`,
    urgency: c.status === "STOPPED" || c.from <= todayIsoDate() ? ("high" as const) : ("medium" as const),
    badge: c.status === "STOPPED" ? { label: "Could not take effect", tone: "destructive" as const } : c.mine ? { label: "With HR", tone: "secondary" as const } : { label: "Approve", tone: "warning" as const },
    unread: true,
    canMarkDone: false,
    ref: { jobChangeId: c.id, employeeId: c.employeeId },
  }));
}

/** Probation reviews the viewer is asked to do. */
async function probationReviewItems(organizationId: string, userId: string): Promise<InboxItem[]> {
  const today = todayIsoDate();
  return (await listMyProbationReviews(organizationId, userId)).map((r) => ({
    key: `probation-review:${r.id}`,
    type: "probation" as const,
    tab: "todo" as const,
    title: `${r.label} · ${r.name}`,
    subtitle: `Probation review · due ${formatDisplayDate(r.dueOn)}`,
    at: r.at.toISOString(),
    href: `/me/probation-reviews/${r.id}`,
    urgency: r.dueOn < today ? ("high" as const) : ("medium" as const),
    badge: r.dueOn < today ? { label: "Overdue", tone: "warning" as const } : null,
    unread: true,
    canMarkDone: false,
    ref: { reviewId: r.id },
  }));
}

/** Duty forms: to sign, to confirm, or for HR to settle. */
async function dutyItems(organizationId: string, reader: Parameters<typeof listDutyTodos>[1]): Promise<InboxItem[]> {
  const today = todayIsoDate();
  return (await listDutyTodos(organizationId, reader)).map((d) => {
    const late = d.tab === "todo" && (d.notBack || d.expectedOn < today);
    return {
      key: `duty:${d.id}:${d.status}`,
      type: "duty" as const,
      tab: d.tab,
      title: d.own ? `Your ${dutyName(d.kind)}` : `${DUTY_TITLE[d.kind]} · ${d.name}`,
      subtitle: `${d.about} · expected at work ${formatDisplayDate(d.expectedOn)}`,
      at: d.at,
      href: `/me/duty/${d.id}`,
      urgency: late ? ("high" as const) : ("medium" as const),
      badge: { label: d.ask, tone: d.tab === "waiting" ? ("secondary" as const) : late ? ("warning" as const) : ("info" as const) },
      unread: true,
      canMarkDone: false,
      ref: { dutyId: d.id },
    };
  });
}

/** Round appraisals waiting for the viewer's step (rating, review, signing, approval). */
async function appraisalItems(): Promise<InboxItem[]> {
  const data = await getMyAppraisals();
  if (!data) return [];
  const today = todayIsoDate();
  const items: InboxItem[] = [];
  for (const a of [...data.mine, ...data.toAct]) {
    const action = a.myActions.find((x) => TODO_ACTIONS.includes(x));
    if (!action) continue;
    const overdue = Boolean(a.dueDate && a.dueDate < today);
    items.push({
      key: `appraisal:${a.id}:${a.taskId ?? a.stage}`,
      type: "appraisal" as const,
      tab: "todo" as const,
      title: a.roles.includes("employee") ? `Appraisal · ${ACTION_LABEL[action]}` : `Appraisal · ${a.employeeName} · ${ACTION_LABEL[action]}`,
      subtitle: `${a.title}${a.dueDate ? ` · due ${formatDisplayDate(a.dueDate)}` : ""}`,
      at: `${a.dueDate ?? today}T00:00:00.000Z`,
      href: `/appraisals/${a.id}`,
      urgency: overdue ? ("high" as const) : ("medium" as const),
      badge: overdue ? { label: "Overdue", tone: "warning" as const } : { label: ACTION_LABEL[action], tone: "info" as const },
      unread: true,
      canMarkDone: false,
      ref: { appraisalId: a.id, ...(a.roles.includes("employee") ? { own: "1" } : {}) },
    });
  }
  return items;
}

const WORKFLOW_TODO = { RETURNED: { type: "leave", badge: "Returned" }, HELD: { type: "workflow", badge: "On hold" }, FOLLOW_UP: { type: "appraisal", badge: "Follow-up" } } as const;

/** Returned leave to correct, requests nobody can sign, and appraisal follow-ups. */
async function workflowTodoItems(user: { id: string; employeeId: string | null; organizationId: string }, permissions: readonly string[]): Promise<InboxItem[]> {
  const today = todayIsoDate();
  return (await listWorkflowTodos(user.id, user.organizationId, user.employeeId, permissions.join(" "))).map((t) => {
    const late = t.kind === "HELD" || (t.dueOn != null && t.dueOn < today);
    return {
      key: `workflow-todo:${t.key}`,
      type: WORKFLOW_TODO[t.kind].type,
      tab: "todo" as const,
      title: t.title,
      subtitle: `${t.detail}${t.kind === "FOLLOW_UP" && t.dueOn ? ` · due ${formatDisplayDate(t.dueOn)}` : ""}`,
      at: t.at,
      href: t.href,
      urgency: late ? ("high" as const) : ("medium" as const),
      badge: { label: WORKFLOW_TODO[t.kind].badge, tone: "warning" as const },
      unread: true,
      // They may decide not to ask for the leave again.
      canMarkDone: t.kind === "RETURNED",
      ref: {},
    };
  });
}

/** Registry requisitions waiting for the viewer's approval (named, or through a permission). */
async function requisitionItems(): Promise<InboxItem[]> {
  const viewer = await getRegistryViewer();
  if (!viewer || !viewer.settings.enabled) return [];
  const rows = await listApprovalsFor(viewer);
  return rows.map((row) => ({
    key: `requisition:${row.recordId}:${row.stepLabel}`,
    type: "requisition" as const,
    tab: "todo" as const,
    title: `Requisition · ${row.requesterName}`,
    subtitle: `${row.reference} · ${row.subject} · ${row.total}`,
    at: (row.waitingSince ?? new Date()).toISOString(),
    href: `/registry/approvals/${row.recordId}`,
    urgency: "medium" as const,
    badge: { label: "Approve", tone: "info" as const },
    unread: true,
    canMarkDone: false,
    ref: { recordId: row.recordId },
  }));
}

const LIFECYCLE_BADGE: Partial<Record<MyLifecycleTask["state"], NonNullable<InboxItem["badge"]>>> = {
  CHECK: { label: "To check", tone: "info" },
  HR_BLOCKED: { label: "Blocked", tone: "destructive" },
  WAITING: { label: "With HR to check", tone: "info" },
  BLOCKED: { label: "HR has been told", tone: "secondary" },
  PUT_OFF: { label: "Put off", tone: "secondary" },
  EARLIER_STEP: { label: "After an earlier step", tone: "secondary" },
  DONE: { label: "Done", tone: "success" },
};

/** Onboarding and exit tasks: the viewer's own, their department's or role's, and HR's checks. */
async function lifecycleItems(): Promise<InboxItem[]> {
  const today = todayIsoDate();
  return (await getMyLifecycleTasks()).map((t) => {
    const todo = asksSomething(t.state);
    const due = t.dueAt?.slice(0, 10) ?? null;
    const overdue = t.state === "TODO" && due != null && due < today;
    return {
      key: lifecycleItemKey(t.kind, t.id),
      type: "lifecycle" as const,
      tab: t.state === "DONE" ? ("done" as const) : todo ? ("todo" as const) : ("waiting" as const),
      title: t.employeeName ? `${t.label} · ${t.employeeName}` : t.label,
      subtitle: `${t.kind === "onboarding" ? "Joining" : "Leaving"}${due && t.state !== "DONE" ? ` · due ${formatDisplayDate(due)}` : ""}`,
      at: t.at,
      href: t.href,
      urgency: overdue || t.state === "HR_BLOCKED" ? ("high" as const) : ("medium" as const),
      badge: overdue ? { label: "Overdue", tone: "warning" as const } : (LIFECYCLE_BADGE[t.state] ?? null),
      unread: true,
      canMarkDone: false,
      ref: { taskId: t.id, kind: t.kind },
    };
  });
}

export type InboxData = {
  userId: string;
  items: InboxItem[];
  counts: InboxCounts;
};

/**
 * Everything in the viewer's unified inbox. Each source keeps its own
 * permission rules; Board members never appear (HR sources exclude them).
 */
export const getInbox = cache(() => loadInbox());

/**
 * For the menu counts: the same To do items, without the leave that is only
 * waiting on others or already decided. Those are never unread, so no count
 * changes; `items` is not the full list.
 */
export function getInboxForCounts(): Promise<InboxData> {
  return loadInbox({ todoOnly: true });
}

async function loadInbox({ todoOnly = false } = {}): Promise<InboxData> {
  const [user, capabilities] = await Promise.all([requireCurrentUser(), getUserCapabilities()]);
  const permissions = capabilities?.permissions ?? [];
  const organizationId = user.organizationId;

  const settled = await Promise.allSettled([
    leaveToDo(),
    todoOnly ? [] : leaveWaitingAndDone(user.id, user.employeeId, organizationId),
    payrollItems(user.id, organizationId, permissions),
    reminderItems(),
    documentItems(),
    requestItems(),
    announcementItems(user.id, organizationId),
    deskInboxItems(),
    expenseItems(),
    signatureItems(),
    appraisalItems(),
    requisitionItems(),
    lifecycleItems(),
    salaryItems(organizationId, permissions),
    capabilities ? finalPayItems(organizationId, capabilities) : [],
    jobChangeItems(organizationId, user, permissions),
    reportingChangeItems(organizationId, user, permissions),
    workflowItems(organizationId, user, permissions),
    probationReviewItems(organizationId, user.id),
    workflowTodoItems(user, permissions),
    capabilities ? dutyItems(organizationId, capabilities) : [],
  ]);
  const raw: InboxItem[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") raw.push(...result.value);
    else console.error("[inbox] source failed:", result.reason);
  }
  // A request the viewer must act on now is not also "decided by you".
  const todoLeave = new Set(raw.filter((i) => i.type === "leave" && i.tab === "todo").map((i) => i.ref.leaveRequestId));
  // The leaving task for final pay is the same thing to do, so it is listed once.
  const finalPayTasks = new Set(raw.filter((i) => i.type === "finalpay").map((i) => i.ref.taskId));
  // One row per key (e.g. a step both assigned to you and in your HR pool).
  const deduped = dedupeInboxItems(
    raw.filter(
      (i) =>
        !(i.key.startsWith("leave-decided:") && todoLeave.has(i.ref.leaveRequestId)) &&
        !(i.type === "lifecycle" && i.ref.taskId && finalPayTasks.has(i.ref.taskId)),
    ),
  );

  const states = await prisma.inboxItemState.findMany({
    where: { userId: user.id, itemKey: { in: deduped.map((i) => i.key) } },
    select: { itemKey: true, readAt: true, doneAt: true },
  });
  const items = applyInboxState(deduped, new Map(states.map((s) => [s.itemKey, s])));
  return { userId: user.id, items, counts: countInbox(items) };
}
