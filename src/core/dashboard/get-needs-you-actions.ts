import { todayIsoDate } from "@/src/lib/today";
import type { HomeSignals } from "@/src/core/dashboard/get-home-signals";
import type { OperationalHomeDashboard } from "@/src/core/dashboard/get-operational-home";
import { orderByDeadline } from "@/src/core/dashboard/needs-you-queue";
import { formatDisplayDate } from "@/src/lib/format";
import { documentInSentence, expiringListHref } from "@/src/modules/hr/lib/document-expiry";
import { probationDecisionHref } from "@/src/modules/hr/lib/probation-decision";

/** "today", "tomorrow", "in 12 days", "3 days ago". */
function inDays(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${Math.abs(days)} days ago`;
}

/** "1 warranty", "4 warranties". */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export type NeedsYouAction = {
  id: string;
  title: string;
  /**
   * For Home, where the days show beside it: no countdown, and it starts with
   * what to do unless it is about one person's date.
   */
  shortTitle?: string;
  reason: string;
  href: string;
  urgency: "high" | "medium" | "low";
  /** Group key for inline category counts. */
  category: NeedsYouCategoryId;
  /** Whole days until the date this is about (negative = past). Drives the days-left badge. */
  dueInDays?: number;
  /** Short verb shown on the row ("Review", "Decide"). */
  actionLabel?: string;
  /** Set when the row is about one person, so the list can show their photo. */
  employeeId?: string;
  personName?: string;
  photoUrl?: string | null;
};

/** "Address", "Address and phone", "Address, phone and 2 more". */
export function listFields(fields: string[]): string {
  if (fields.length === 0) return "Details";
  if (fields.length === 1) return fields[0]!;
  if (fields.length <= 3) return `${fields.slice(0, -1).join(", ")} and ${fields[fields.length - 1]}`;
  return `${fields.slice(0, 2).join(", ")} and ${fields.length - 2} more`;
}

/** Stock items listed one by one in Needs you; any more share one row. */
const STOCK_ROWS = 4;

/** Whole UTC days from today to an ISO date (yyyy-mm-dd…). */
function daysFromToday(isoDate: string, today: string): number {
  return Math.round(
    (Date.parse(isoDate.slice(0, 10)) - Date.parse(today)) / 86_400_000,
  );
}

export type NeedsYouCategoryId =
  | "leave"
  | "contracts"
  | "probation"
  | "documents"
  | "assets"
  | "changes"
  | "lifecycle"
  | "personal"
  | "follow-up";

export type NeedsYouCategory = {
  id: NeedsYouCategoryId;
  label: string;
  count: number;
  href: string;
};

export type NeedsYouResult = {
  actions: NeedsYouAction[];
  categories: NeedsYouCategory[];
  /** Rows in the Needs you list, including items with no category chip. */
  attentionTotal: number;
};

/**
 * Unified “Needs you” stream + category tallies for the dashboard.
 * Permission-filtered; deep-links to existing list/detail routes only.
 * Each operational fact appears once here (not also as KPI tiles / queue cards).
 */
export async function getNeedsYouActions(
  dashboard: OperationalHomeDashboard & Partial<HomeSignals>,
): Promise<NeedsYouResult> {
  const actions: NeedsYouAction[] = [];

  for (const request of dashboard.pendingLeaveForMe) {
    actions.push({
      id: `leave-${request.id}`,
      title: `Approve leave · ${request.employeeName}`,
      shortTitle: `Approve ${request.employeeName}'s leave`,
      reason: `${request.leaveTypeName} · ${formatDisplayDate(request.startDate)}–${formatDisplayDate(request.endDate)}`,
      href: `/people/leave/${request.id}`,
      urgency: "high",
      category: "leave",
      dueInDays: daysFromToday(request.startDate, todayIsoDate()),
      actionLabel: "Review",
      employeeId: request.employeeId,
      personName: request.employeeName,
    });
  }

  for (const notice of (dashboard.absenceNotices ?? []).slice(0, 8)) {
    actions.push({
      id: `absence-${notice.id}`,
      title: `Absent · ${notice.employeeName}`,
      reason: `${notice.reason} · from ${formatDisplayDate(notice.from)}`,
      href: `/people/leave/absences/${notice.id}`,
      urgency: "high",
      category: "leave",
      dueInDays: daysFromToday(notice.from, todayIsoDate()),
      actionLabel: "Open",
      employeeId: notice.employeeId,
      personName: notice.employeeName,
    });
  }

  // Sick leave cases: held pay first (someone is unpaid until it is decided).
  for (const alert of (dashboard.sickCaseAlerts ?? []).slice(0, 10)) {
    const days = daysFromToday(alert.dueOn, todayIsoDate());
    actions.push({
      id: alert.id,
      title: alert.title,
      shortTitle: alert.title,
      reason: alert.reason,
      href: `/people/leave/sick-cases/${alert.caseId}`,
      urgency: alert.kind === "decide" || days < 0 ? "high" : alert.kind === "close" ? "low" : "medium",
      category: "leave",
      dueInDays: days,
      actionLabel: alert.kind === "decide" ? "Decide" : alert.kind === "close" ? "Close" : "Open",
      employeeId: alert.employeeId,
      personName: alert.employeeName,
    });
  }

  // A contract whose end is already decided (leaving started, renewal under
  // way) needs no one: the leaving tasks or the renewal carry it from there.
  for (const contract of dashboard.contractsExpiring.filter((row) => !row.settled).slice(0, 8)) {
    actions.push({
      id: `contract-${contract.id}`,
      title: `${contract.employeeName}'s contract ends ${inDays(contract.daysUntilExpiry)}`,
      shortTitle: `${contract.employeeName}'s contract ${contract.daysUntilExpiry < 0 ? "ended" : "ends"}`,
      reason:
        contract.daysUntilExpiry < 0
          ? `Ended ${formatDisplayDate(contract.endDate)} — review renewal or close (does not auto-terminate employment)`
          : `${contract.positionTitle} · ends ${formatDisplayDate(contract.endDate)}`,
      href: `/people/employees/${contract.employeeId}/contracts/${contract.id}`,
      urgency: contract.daysUntilExpiry <= 30 ? "high" : "medium",
      category: "contracts",
      dueInDays: contract.daysUntilExpiry,
      actionLabel: "Review",
      employeeId: contract.employeeId,
      personName: contract.employeeName,
    });
  }

  let probationSoonCount = 0;
  for (const probation of dashboard.probationsEnding.slice(0, 6)) {
    if (probation.daysUntilEnd > dashboard.probationWarningDays) continue;
    probationSoonCount += 1;
    actions.push({
      id: `probation-${probation.id}`,
      title: `${probation.employeeName}'s probation ${probation.daysUntilEnd < 0 ? "ended" : "ends"} ${inDays(probation.daysUntilEnd)}`,
      shortTitle: `${probation.employeeName}'s probation ${probation.daysUntilEnd < 0 ? "ended" : "ends"}`,
      reason: `${probation.positionTitle} · ${probation.daysUntilEnd < 0 ? "ended" : "ends"} ${formatDisplayDate(probation.probationEndDate)}`,
      href: dashboard.canDecideProbation
        ? probationDecisionHref(probation.employeeId, probation.id)
        : `/people/employees/${probation.employeeId}/contracts/${probation.id}`,
      urgency: probation.daysUntilEnd <= 7 ? "high" : "medium",
      category: "probation",
      dueInDays: probation.daysUntilEnd,
      actionLabel: "Decide",
      employeeId: probation.employeeId,
      personName: probation.employeeName,
    });
  }

  const documents = dashboard.expiringDocuments ?? [];
  for (const document of documents.slice(0, 8)) {
    const late = document.daysLeft < 0;
    const what = `${document.employeeName}'s ${documentInSentence(document.name)}`;
    actions.push({
      id: `document-${document.kind}-${document.id}`,
      title: `${what} ${late ? "ran out" : "runs out"} ${inDays(document.daysLeft)}`,
      shortTitle: `${what} ${late ? "ran out" : "runs out"}`,
      reason: [
        document.positionTitle,
        formatDisplayDate(document.expiryDate),
        document.remindedOn ? `${document.firstName} was reminded ${formatDisplayDate(document.remindedOn)}` : null,
      ].filter(Boolean).join(" · "),
      href: expiringListHref(document.kind, document.id),
      urgency: document.daysLeft <= 7 ? "high" : "medium",
      category: "documents",
      dueInDays: document.daysLeft,
      actionLabel: "Add new copy",
      employeeId: document.employeeId,
      personName: document.employeeName,
    });
  }

  const probationLeavers = dashboard.probationLeavers ?? [];
  for (const leaver of probationLeavers) {
    actions.push({
      id: `probation-leaver-${leaver.contractId}`,
      title: leaver.closed
        ? `${leaver.employeeName}'s contract has closed`
        : `${leaver.employeeName}'s last day is ${inDays(leaver.daysUntilLast)}`,
      shortTitle: leaver.closed ? `${leaver.employeeName}'s contract has closed` : `${leaver.employeeName}'s last day`,
      reason: leaver.closed
        ? `Last day ${formatDisplayDate(leaver.lastWorkingDay)} — finish the final pay and their exit`
        : `Not continuing after probation · contract closes after ${formatDisplayDate(leaver.lastWorkingDay)}`,
      href: leaver.closed
        ? `/people/employees/${leaver.employeeId}/lifecycle#offboarding`
        : `/people/employees/${leaver.employeeId}/contracts/${leaver.contractId}`,
      urgency: "medium",
      category: "probation",
      dueInDays: leaver.daysUntilLast,
      actionLabel: leaver.closed ? "Finish exit" : "Review",
      employeeId: leaver.employeeId,
      personName: leaver.employeeName,
    });
  }

  if (dashboard.canViewAssets) {
    const { warrantyWithin90Count, inRepairCount, overdueLoanCount } =
      dashboard.assetAttention;

    if (overdueLoanCount > 0) {
      actions.push({
        id: "assets-overdue-loans",
        title: "Overdue asset loans",
        shortTitle: `Chase ${count(overdueLoanCount, "overdue asset loan", "overdue asset loans")}`,
        reason: `${overdueLoanCount} open assignment${overdueLoanCount === 1 ? "" : "s"} past the return date`,
        href: "/assets?loan=overdue",
        urgency: "high",
        category: "assets",
      });
    }

    if (warrantyWithin90Count > 0) {
      actions.push({
        id: "assets-warranty",
        title: "Asset warranties ending soon",
        shortTitle: `Check ${count(warrantyWithin90Count, "warranty", "warranties")} ending soon`,
        reason: `${warrantyWithin90Count} ending within 90 days`,
        href: "/assets?warranty=90",
        urgency: warrantyWithin90Count >= 5 ? "high" : "medium",
        category: "assets",
      });
    }

    const maintenance = dashboard.maintenanceDue ?? { due: 0, overdue: 0 };
    if (maintenance.due > 0) {
      const soon = maintenance.due - maintenance.overdue;
      actions.push({
        id: "assets-maintenance",
        title: "Asset maintenance due",
        shortTitle: `Arrange maintenance for ${count(maintenance.due, "asset", "assets")}`,
        reason: [maintenance.overdue ? `${maintenance.overdue} overdue` : null, soon ? `${soon} due within 30 days` : null].filter(Boolean).join(", "),
        href: "/assets/attention",
        urgency: maintenance.overdue > 0 ? "high" : "medium",
        category: "assets",
      });
    }

    if (inRepairCount > 0) {
      actions.push({
        id: "assets-in-repair",
        title: "Assets in repair",
        shortTitle: `Follow up ${count(inRepairCount, "asset", "assets")} in repair`,
        reason: `${inRepairCount} awaiting return to service`,
        href: "/assets?status=IN_REPAIR",
        urgency: "medium",
        category: "assets",
      });
    }
  }

  // Each stock request to decide on its own, so Home can open it in the side
  // panel. Approved ones to give out, and any past the ones listed, together.
  const stockRequests = dashboard.stockRequestsWaiting;
  const requestsWaiting = stockRequests?.total ?? 0;
  const listedRequests = stockRequests?.toDecide ?? [];
  for (const request of listedRequests) {
    actions.push({
      id: `stockreq-${request.id}`,
      title: `${request.forName} asks for stock`,
      shortTitle: `Approve ${request.forName}'s stock request`,
      reason: request.neededBy ? `${request.items} · needed by ${formatDisplayDate(request.neededBy)}` : request.items,
      href: `/assets/inventory/requests/${request.id}`,
      urgency: "medium",
      category: "assets",
      ...(request.neededBy ? { dueInDays: daysFromToday(request.neededBy, todayIsoDate()) } : {}),
      actionLabel: "Decide",
      employeeId: request.employeeId,
      personName: request.forName,
    });
  }
  const otherRequests = requestsWaiting - listedRequests.length;
  if (otherRequests > 0) {
    const onlyToGiveOut = otherRequests === (stockRequests?.toIssue ?? 0);
    actions.push({
      id: "stock-requests",
      title: `${count(otherRequests, "stock request", "stock requests")} waiting for you`,
      shortTitle: `${onlyToGiveOut ? "Give out" : "Go through"} ${count(otherRequests, "stock request", "stock requests")}`,
      reason: onlyToGiveOut ? "Approved, ready to give out" : "To approve or give out",
      href: "/assets/attention?view=requests",
      urgency: "medium",
      category: "assets",
      actionLabel: "Open",
    });
  }

  // Stock to order, one row per item (the worst first), the rest together.
  // Worked out from the ledger on each load, so receiving stock clears it.
  const stockAlerts = dashboard.canViewStock ? (dashboard.stockAlerts ?? []) : [];
  for (const alert of stockAlerts.slice(0, STOCK_ROWS)) {
    actions.push({
      id: `stock-${alert.itemId}`,
      title: alert.title,
      shortTitle: `Reorder ${alert.name}`,
      reason: alert.message,
      href: dashboard.canReceiveStock ? `/assets/inventory/receive?item=${alert.itemId}` : `/assets?item=${alert.itemId}`,
      urgency: alert.level === "reorder" ? "medium" : "high",
      category: "assets",
      actionLabel: dashboard.canReceiveStock ? "Receive" : "Open",
    });
  }
  if (stockAlerts.length > STOCK_ROWS) {
    const more = stockAlerts.length - STOCK_ROWS;
    actions.push({
      id: "stock-more",
      title: `${more} more stock item${more === 1 ? "" : "s"} to reorder`,
      shortTitle: `Reorder ${count(more, "more stock item", "more stock items")}`,
      reason: "At or below their reorder points",
      href: "/assets?part=supplies&stock=attention",
      urgency: "medium",
      category: "assets",
      actionLabel: "Open",
    });
  }

  const { personal: personalChanges, bank: bankChanges } = dashboard.changeRequestsWaiting ?? { personal: 0, bank: 0 };
  // Each personal details change on its own, so Home can open it in the side
  // panel. Any past the ones listed stay together as one item.
  const listedChanges = dashboard.personalChangeRequests ?? [];
  for (const change of listedChanges) {
    actions.push({
      id: `change-${change.id}`,
      title: `${change.employeeName} asks to change their details`,
      shortTitle: `Check ${change.employeeName}'s details change`,
      reason: `${listFields(change.fields)} · asked ${formatDisplayDate(change.createdAt.slice(0, 10))}`,
      href: "/people/change-requests",
      urgency: "medium",
      category: "changes",
      actionLabel: "Review",
      employeeId: change.employeeId,
      personName: change.employeeName,
    });
  }
  const unlistedChanges = personalChanges - listedChanges.length;
  if (unlistedChanges > 0) {
    actions.push({
      id: "change-requests-personal",
      title: listedChanges.length ? "More personal details changes to review" : "Personal details changes to review",
      shortTitle: `Check ${count(unlistedChanges, "details change", "details changes")}`,
      reason: `${unlistedChanges} ${listedChanges.length ? "more " : ""}employee request${unlistedChanges === 1 ? "" : "s"} waiting for HR`,
      href: "/people/change-requests",
      urgency: "medium",
      category: "changes",
    });
  }
  if (bankChanges > 0) {
    actions.push({
      id: "change-requests-bank",
      title: "Bank account changes to review",
      shortTitle: `Check ${count(bankChanges, "bank account change", "bank account changes")}`,
      reason: `${bankChanges} change${bankChanges === 1 ? "" : "s"} waiting for you or another payroll person`,
      href: "/payroll/bank-changes",
      urgency: "medium",
      category: "changes",
    });
  }

  const today = todayIsoDate();
  const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  for (const task of dashboard.myLifecycleTasks ?? []) {
    const due = task.dueAt?.slice(0, 10) ?? null;
    actions.push({
      id: `lifecycle-${task.id}`,
      title: task.employeeName ? `${task.label} · ${task.employeeName}` : task.label,
      reason: `${task.kind === "onboarding" ? "Onboarding" : "Offboarding"} task${
        due ? (due < today ? ` · overdue since ${formatDisplayDate(due)}` : ` · due ${formatDisplayDate(due)}`) : ""
      }`,
      href: task.href,
      urgency: due && due <= soon ? "high" : "medium",
      category: "lifecycle",
      ...(due ? { dueInDays: daysFromToday(due, today) } : {}),
      actionLabel: "Open",
      ...(task.employeeName ? { employeeId: task.employeeId, personName: task.employeeName } : {}),
    });
  }
  if ((dashboard.unassignedLifecycleTaskCount ?? 0) > 0) {
    actions.push({
      id: "lifecycle-unassigned",
      title: "Joining and leaving tasks with no one assigned",
      shortTitle: `Assign ${count(dashboard.unassignedLifecycleTaskCount ?? 0, "joining or leaving task", "joining and leaving tasks")}`,
      reason: `${dashboard.unassignedLifecycleTaskCount} open task${dashboard.unassignedLifecycleTaskCount === 1 ? " has" : "s have"} nobody who can do ${dashboard.unassignedLifecycleTaskCount === 1 ? "it" : "them"}`,
      href: "/people/lifecycle",
      urgency: "medium",
      category: "lifecycle",
    });
  }

  const drafts = dashboard.draftsWaiting ?? { employee: 0, asset: 0 };
  if (drafts.employee > 0) {
    actions.push({
      id: "drafts-employee",
      title: "New people to approve",
      shortTitle: `Approve ${count(drafts.employee, "new person", "new people")}`,
      reason: `${drafts.employee} entered by someone else, waiting for a second HR person`,
      href: "/people/drafts",
      urgency: "medium",
      category: "changes",
    });
  }
  if (drafts.asset > 0) {
    actions.push({
      id: "drafts-asset",
      title: "New assets to approve",
      shortTitle: `Approve ${count(drafts.asset, "new asset", "new assets")}`,
      reason: `${drafts.asset} entered by someone else, waiting for approval`,
      href: "/assets/attention?view=entries",
      urgency: "medium",
      category: "changes",
    });
  }

  if (dashboard.accessReviewDue) {
    actions.push({
      id: "access-review-due",
      title: "Access review due",
      shortTitle: "Do the access review",
      reason: "Check who can sign in and what they can do (every 90 days)",
      href: "/administration/access/review",
      urgency: "medium",
      category: "changes",
      actionLabel: "Start",
    });
  }

  const followUp = (input: {
    id: string;
    title: string;
    shortTitle: string;
    reason: string;
    href: string;
    dueInDays?: number;
    high?: boolean;
  }) => {
    actions.push({
      id: input.id,
      title: input.title,
      shortTitle: input.shortTitle,
      reason: input.reason,
      href: input.href,
      urgency: input.high ? "high" : "medium",
      category: "follow-up",
      ...(input.dueInDays !== undefined ? { dueInDays: input.dueInDays } : {}),
      actionLabel: "Open",
    });
  };

  if ((dashboard.openPayRunCount ?? 0) > 0) {
    const n = dashboard.openPayRunCount ?? 0;
    followUp({
      id: "open-pay-run",
      title: n === 1 ? "A pay period is still open" : `${n} pay periods are still open`,
      shortTitle: `Finish ${n === 1 ? "the open pay period" : `${n} open pay periods`}`,
      reason: dashboard.openPayRunDetail || "Calculate, approve and post",
      href: dashboard.openPayRunHref || "/payroll",
    });
  }
  if ((dashboard.undeliveredPayslipCount ?? 0) > 0) {
    const n = dashboard.undeliveredPayslipCount ?? 0;
    followUp({
      id: "payslips-undelivered",
      title: "Payslips not delivered",
      shortTitle: `Send ${count(n, "undelivered payslip", "undelivered payslips")}`,
      reason: `${n} posted ${n === 1 ? "slip is" : "slips are"} unreleased, or the email did not send`,
      href: "/reports/payroll/payslip-delivery",
    });
  }
  if ((dashboard.paymentExceptionCount ?? 0) > 0) {
    const n = dashboard.paymentExceptionCount ?? 0;
    followUp({
      id: "payment-exceptions",
      title: "Payments that did not go through",
      shortTitle: `Sort out ${count(n, "payment problem", "payment problems")}`,
      reason: `${n} returned, failed, or not yet matched`,
      href: "/reports/payroll/payment-exceptions",
    });
  }
  if ((dashboard.payrollNotReadyCount ?? 0) > 0) {
    const n = dashboard.payrollNotReadyCount ?? 0;
    followUp({
      id: "payroll-not-ready",
      title: "People who cannot be paid yet",
      shortTitle: `Complete pay details for ${count(n, "person", "people")}`,
      reason: `${n} ${n === 1 ? "is" : "are"} missing pay details`,
      href: "/reports/payroll/readiness",
    });
  }
  if (dashboard.filing) {
    followUp({
      id: "statutory-filing",
      title: "NIS and PAYE are due",
      shortTitle: "Pay and file NIS and PAYE",
      reason: dashboard.filing.reason,
      href: "/reports/payroll/remittance",
      dueInDays: dashboard.filing.dueInDays,
      high: dashboard.filing.dueInDays <= 3,
    });
  }
  if (dashboard.td4) {
    followUp({
      id: "td4-due",
      title: "TD4 returns are due",
      shortTitle: "File the TD4 returns",
      reason: dashboard.td4.reason,
      href: "/reports/payroll/td4",
      dueInDays: dashboard.td4.dueInDays,
      high: dashboard.td4.dueInDays <= 7,
    });
  }
  if ((dashboard.missingDocumentCount ?? 0) > 0) {
    const n = dashboard.missingDocumentCount ?? 0;
    followUp({
      id: "missing-documents",
      title: "Employee files are incomplete",
      shortTitle: `Finish ${count(n, "employee file", "employee files")}`,
      reason: `${n} ${n === 1 ? "person is" : "people are"} missing a required document`,
      href: "/reports/people/missing-documents",
    });
  }
  for (const todo of (dashboard.workflowTodos ?? []).slice(0, 6)) {
    followUp({
      id: `workflow-${todo.key}`,
      title: todo.title,
      shortTitle: todo.title,
      reason: todo.detail,
      href: todo.href,
      dueInDays: todo.dueOn ? daysFromToday(todo.dueOn, todayIsoDate()) : undefined,
      high: todo.kind !== "FOLLOW_UP",
    });
  }
  if ((dashboard.appraisalsWaitingCount ?? 0) > 0) {
    const n = dashboard.appraisalsWaitingCount ?? 0;
    followUp({
      id: "appraisals-waiting",
      title: n === 1 ? "An appraisal is waiting on you" : `${n} appraisals are waiting on you`,
      shortTitle: `Complete ${count(n, "appraisal", "appraisals")}`,
      reason: "Yours to rate, finalise, or approve",
      href: "/appraisals",
    });
  }
  if ((dashboard.openCaseCount ?? 0) > 0) {
    const n = dashboard.openCaseCount ?? 0;
    followUp({
      id: "open-cases",
      title: n === 1 ? "1 open case" : `${n} open cases`,
      shortTitle: `Follow up ${count(n, "open case", "open cases")}`,
      reason: "Disciplinary and grievance cases still in progress",
      href: "/cases",
    });
  }

  if (dashboard.vacationForfeitureWarning) {
    actions.push({
      id: "vacation-forfeiture",
      title: "Mandatory vacation cannot roll over",
      shortTitle: "Book your mandatory vacation",
      reason: dashboard.vacationForfeitureWarning.message,
      href: "/me/leave/new",
      urgency: dashboard.vacationForfeitureWarning.isUrgent ? "high" : "medium",
      category: "personal",
    });
  }

  const sorted = orderByDeadline(actions).slice(0, 20);

  const categories: NeedsYouCategory[] = [];

  const sickCaseCount = dashboard.sickCaseAlerts?.length ?? 0;
  const leaveWaiting = dashboard.pendingLeaveCount + (dashboard.absenceNotices?.length ?? 0) + sickCaseCount;
  if ((dashboard.canApproveLeave || sickCaseCount > 0) && leaveWaiting > 0) {
    categories.push({
      id: "leave",
      label: "Leave",
      count: leaveWaiting,
      href: dashboard.pendingLeaveCount > 0 ? "/people/leave#approvals" : "/people/leave/approvals",
    });
  }

  if (dashboard.canViewContracts && dashboard.contractsExpiringCount > 0) {
    categories.push({
      id: "contracts",
      label: "Contracts",
      count: dashboard.contractsExpiringCount,
      href: "/contracts?within=90",
    });
  }

  const probationAttention =
    dashboard.canViewContracts
      ? Math.max(dashboard.probationsEndingSoonCount, probationSoonCount) + probationLeavers.length
      : 0;
  if (probationAttention > 0) {
    categories.push({
      id: "probation",
      label: "Probation",
      count: probationAttention,
      href: "/contracts",
    });
  }

  if (documents.length > 0) {
    categories.push({
      id: "documents",
      label: "Documents",
      count: documents.length,
      href: "/people/documents/expiring",
    });
  }

  {
    const { warrantyWithin90Count, inRepairCount, overdueLoanCount } =
      dashboard.assetAttention;
    const assetCount = dashboard.canViewAssets
      ? warrantyWithin90Count + inRepairCount + overdueLoanCount + (dashboard.maintenanceDue?.due ?? 0)
      : 0;
    const stockCount = stockAlerts.length + requestsWaiting;
    if (assetCount + stockCount > 0) {
      categories.push({
        id: "assets",
        label: "Resources",
        count: assetCount + stockCount,
        href:
          assetCount > 0 && stockCount > 0
            ? "/assets/attention"
            : stockAlerts.length > 0
              ? "/assets?part=supplies&stock=attention"
              : requestsWaiting > 0
                ? "/assets/attention?view=requests"
              : overdueLoanCount > 0
                ? "/assets?loan=overdue"
                : warrantyWithin90Count > 0
                  ? "/assets?warranty=90"
                  : "/assets?status=IN_REPAIR",
      });
    }
  }

  const lifecycleCount = (dashboard.myLifecycleTasks?.length ?? 0) + (dashboard.unassignedLifecycleTaskCount ?? 0);
  if (lifecycleCount > 0) {
    categories.push({
      id: "lifecycle",
      label: "Joining and leaving tasks",
      count: lifecycleCount,
      href: dashboard.unassignedLifecycleTaskCount ? "/people/lifecycle" : "/notifications?type=lifecycle",
    });
  }

  if (personalChanges + bankChanges > 0) {
    categories.push({
      id: "changes",
      label: "Change requests",
      count: personalChanges + bankChanges,
      href: personalChanges > 0 ? "/people/change-requests" : "/payroll/bank-changes",
    });
  }

  if (dashboard.vacationForfeitureWarning) {
    categories.push({
      id: "personal",
      label: "Your leave",
      count: 1,
      href: "/me/leave/new",
    });
  }

  const attentionTotal = sorted.length;

  return { actions: sorted, categories, attentionTotal };
}
