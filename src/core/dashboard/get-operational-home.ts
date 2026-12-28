import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { countUnreachableLifecycleTasks, getMyLifecycleTasks } from "@/src/modules/hr/data/get-my-lifecycle-tasks";
import {
  addUtcDays,
  contractsExpiringWhere,
  getHomeContractsExpiring,
  getHomeExpiringDocuments,
  getHomePersonalChanges,
  getHomeProbationsEnding,
  getHomeStockRequests,
  getHomeViewer,
  probationWaitingWhere,
  startOfUtcDay,
  type HomeContractExpiring,
  type HomePersonalChange,
  type HomeProbationEnding,
} from "@/src/core/dashboard/home-lists";
import { lastReminderDays, type ExpiringDocument } from "@/src/modules/hr/data/get-expiring-documents";
import { asksSomething } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { cache } from "react";

import { listMaintenanceDue } from "@/src/modules/assets/data/get-maintenance";
import { prisma } from "@/lib/prisma";
import { noticesWaitingOn } from "@/src/modules/governance/data/absence-notices";
import { governedLeaveIds } from "@/src/modules/governance/data/my-tasks";
import { getLastAccessReview } from "@/src/modules/admin/data/get-access-review";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { countAssetDraftsToApprove } from "@/src/modules/assets/data/asset-drafts";
import { countWaitingDrafts } from "@/src/modules/admin/data/get-record-drafts";
import { isReviewDue } from "@/src/modules/admin/lib/access-review";
import type { Prisma } from "@/generated/prisma/client";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import {
  getAssetAttentionMetrics,
  type AssetAttentionMetrics,
} from "@/src/modules/assets/data/get-asset-attention-metrics";
import { getVacationForfeitureWarningForEmployee } from "@/src/modules/hr/data/get-vacation-forfeiture-warning";
import type { VacationForfeitureWarning } from "@/src/modules/hr/data/get-vacation-forfeiture-warning";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { getSickCaseAlerts } from "@/src/modules/hr/data/get-sick-case-alerts";
import type { SickCaseAlert } from "@/src/modules/hr/lib/sick-case-alerts";
import { probationDecisionsFromDate } from "@/src/modules/hr/lib/probation-decision-where";
import { todayIsoDate } from "@/src/lib/today";
import { loadHomeStockAlerts, type HomeStockAlert } from "@/src/modules/inventory/data/get-stock-alerts";
import { NO_STOCK_REQUESTS, type StockRequestsWaiting } from "@/src/modules/inventory/data/get-request-counts";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type HomeExpiringDocument = ExpiringDocument & { remindedOn: string | null };

export type OperationalHomeDashboard = {
  userId: string;
  userName: string;
  firstName: string;
  pendingLeaveForMe: {
    id: string;
    requestNumber: string | null;
    employeeId: string;
    employeeName: string;
    leaveTypeName: string;
    startDate: string;
    endDate: string;
  }[];
  pendingLeaveCount: number;
  /** Absences someone reported, waiting on the viewer. */
  absenceNotices?: { id: string; employeeId: string; employeeName: string; from: string; reason: string }[];
  /** Sick leave cases needing the viewer (leave.medical.view holders only). */
  sickCaseAlerts?: SickCaseAlert[];
  /** HR only: documents run out or running out, with the day the person was last reminded. */
  expiringDocuments?: HomeExpiringDocument[];
  contractsExpiring: HomeContractExpiring[];
  contractsExpiringCount: number;
  /** Current contracts ending within 30 days (subset of 90-day window). */
  contractsExpiringUrgentCount: number;
  probationsEnding: HomeProbationEnding[];
  /** People not continuing after probation: the last day is near, or the exit is unfinished. */
  probationLeavers: {
    contractId: string;
    employeeId: string;
    employeeName: string;
    lastWorkingDay: string;
    daysUntilLast: number;
    closed: boolean;
  }[];
  /** May record a probation decision (the same people who may close a contract). */
  canDecideProbation: boolean;
  /** Active current contracts whose probation still needs a decision, now or later. */
  probationsEndingCount: number;
  /** Subset already ended or ending within probationWarningDays. */
  probationsEndingSoonCount: number;
  /** The organisation's probation warning window (Settings → Employment setup). */
  probationWarningDays: number;
  currentlyOnLeaveCount: number;
  canApproveLeave: boolean;
  canViewLeave: boolean;
  canViewContracts: boolean;
  canViewPeople: boolean;
  /** Birthdays and work anniversaries on Coming up (people.occasions.view or people.manage). */
  canViewOccasions: boolean;
  canViewPayroll: boolean;
  /** Assets feature on + assets.view|manage. Drives home asset attention tiles. */
  canViewAssets: boolean;
  canViewLifecycle: boolean;
  /** Real register counts when `canViewAssets`; otherwise zeros. */
  assetAttention: AssetAttentionMetrics;
  /** Assets feature on + inventory.view: stock at its reorder point, critical or out (worst first). */
  canViewStock?: boolean;
  /** inventory.receive: stock alerts open Receive stock instead of the item. */
  canReceiveStock?: boolean;
  stockAlerts?: HomeStockAlert[];
  /** Stock requests to approve or give out (their steps, or inventory.issue). */
  stockRequestsWaiting?: StockRequestsWaiting;
  /** Asset maintenance schedules overdue or due within 30 days, in the viewer's scope. */
  maintenanceDue?: { due: number; overdue: number };
  vacationForfeitureWarning: VacationForfeitureWarning | null;
  /** Employees' change requests waiting for this viewer (HR: personal; payroll: bank). */
  changeRequestsWaiting: { personal: number; bank: number };
  /**
   * The oldest personal details changes waiting for this viewer, one each, so
   * Home can open them in its side panel. Field names only, never values.
   */
  personalChangeRequests?: HomePersonalChange[];
  /** Role managers: the quarterly access review is due (never done, or 90+ days ago). */
  accessReviewDue: boolean;
  /** New people / assets entered by someone else, waiting for this approver. */
  draftsWaiting: { employee: number; asset: number };
  /** Onboarding / exit tasks that ask this user to do something (earliest due first). */
  myLifecycleTasks: Array<{
    id: string;
    kind: "onboarding" | "offboarding";
    label: string;
    employeeId: string;
    /** Null when the task is about the viewer. */
    employeeName: string | null;
    dueAt: string | null;
    /** The case for HR; To do for an owner who may not open it. */
    href: string;
  }>;
  /** HR: open tasks on open cases that nobody can act on. */
  unassignedLifecycleTaskCount: number;
};

type PendingLeaveRow = {
  id: string;
  requestNumber: string | null;
  employeeId: string;
  startDate: Date;
  endDate: Date;
  leaveTypeLabel: string | null;
  leaveType: { name: string };
  employee: { firstName: string; lastName: string };
};

/** Deduped per React request — layout/stream/page share one dashboard load. */
export const getOperationalHomeDashboard = cache(async function getOperationalHomeDashboard(): Promise<OperationalHomeDashboard | null> {
  // Reuse the per-request session user instead of a fresh query.
  // Reminder notifications (contract expiry, vacation forfeiture) are handled
  // by the scheduled jobs runner — this read path stays side-effect free.
  const viewer = await getHomeViewer();
  if (!viewer) return null;
  const { capabilities, user, organizationId, canViewContracts, canDecideProbation, canViewPeople, canViewPayroll } = viewer;

  const canApproveLeave = capabilities.canAny("leave.approve", "leave.manage");
  const canViewLeave = capabilities.canAny(
    "leave.request",
    "leave.approve",
    "leave.manage",
  );
  const canViewOccasions = capabilities.canAny("people.occasions.view", "people.manage");
  const canViewLifecycle = capabilities.canAny(
    "people.manage",
    "people.directory.view",
  );

  const today = startOfUtcDay();
  const in30Days = addUtcDays(today, 30);
  const canCountOnLeave = canViewLeave && Boolean(organizationId);

  // Board members are payroll-only and excluded from HR counts and queues.
  const [assetsFeatureEnabled, assetAccess, governedLeave, absenceNotices, sickCaseAlerts, probationWarningDays, expiringDocuments] = await Promise.all([
    isFeatureEnabled("assets"),
    getAssetAccess(),
    organizationId
      ? governedLeaveIds(
          { userId: capabilities.userId, organizationId, permissions: capabilities.permissions },
          capabilities.can("leave.manage") ? "all" : "mine",
        )
      : [],
    organizationId
      ? noticesWaitingOn({ userId: capabilities.userId, organizationId, permissions: capabilities.permissions })
      : [],
    organizationId && capabilities.can("leave.medical.view")
      ? getSickCaseAlerts(organizationId, todayIsoDate()).catch(() => [])
      : [],
    getProbationWarningDays(organizationId),
    getHomeExpiringDocuments()
      .then(async (documents): Promise<HomeExpiringDocument[]> => {
        const reminded = await lastReminderDays(documents.map((document) => document.id));
        return documents.map((document) => ({ ...document, remindedOn: reminded.get(document.id) ?? null }));
      })
      .catch((error) => {
        console.error("[home] expiring documents failed:", error);
        return [];
      }),
  ]);
  // Tiles count only assets inside the viewer's scope (scoped grants included).
  const canViewAssets = assetsFeatureEnabled && Boolean(assetAccess?.can("view"));
  const pendingLeaveWhere: Prisma.LeaveRequestWhereInput = {
    ...(organizationId ? { organizationId } : {}),
    employee: staffOnlyEmployeeWhere(),
    OR: [{ id: { in: governedLeave } }, capabilities.can("leave.manage")
      ? {
          status: {
            in: ["SUBMITTED", "PENDING_APPROVAL", "MANAGER_APPROVED"],
          },
          approvalSteps: {
            some: { status: "PENDING" },
          },
        }
      : {
          status: {
            in: ["SUBMITTED", "PENDING_APPROVAL"],
          },
          approvalSteps: {
            some: {
              status: "PENDING",
              approverUserId: capabilities.userId,
            },
          },
        }],
  };

  const contractsWhere = contractsExpiringWhere(organizationId, today);

  const probationWarningEnd = addUtcDays(today, probationWarningDays);
  const probationEndingWhere = probationWaitingWhere(organizationId);

  let pendingLeaveForMe: PendingLeaveRow[] = [];
  let pendingLeaveCount = 0;
  let contractsExpiring: HomeContractExpiring[] = [];
  let contractsExpiringCount = 0;
  let contractsExpiringUrgentCount = 0;
  let probationsEnding: HomeProbationEnding[] = [];
  let probationLeavers: OperationalHomeDashboard["probationLeavers"] = [];
  let probationsEndingCount = 0;
  let probationsEndingSoonCount = 0;
  let currentlyOnLeaveCount = 0;
  const changeRequestsWaiting = { personal: 0, bank: 0 };
  let personalChangeRequests: HomePersonalChange[] = [];
  let accessReviewDue = false;
  const draftsWaiting = { employee: 0, asset: 0 };
  let myLifecycleTasks: OperationalHomeDashboard["myLifecycleTasks"] = [];
  let unassignedLifecycleTaskCount = 0;
  const canDecidePersonalChanges = capabilities.can("people.manage");
  const canDecideBankChanges = capabilities.canAny("payroll.bank_accounts.update", "payroll.manage");
  let vacationForfeitureWarning: OperationalHomeDashboard["vacationForfeitureWarning"] =
    null;
  const canViewStock = assetsFeatureEnabled && capabilities.can("inventory.view");
  let stockAlerts: HomeStockAlert[] = [];
  let stockRequestsWaiting = NO_STOCK_REQUESTS;
  let maintenanceDue = { due: 0, overdue: 0 };
  let assetAttention: AssetAttentionMetrics = {
    availableCount: 0,
    assignedCount: 0,
    inRepairCount: 0,
    warrantyWithin90Count: 0,
    overdueLoanCount: 0,
  };

  await Promise.all([
    (async () => {
      if (!canViewAssets) {
        return;
      }
      assetAttention = await getAssetAttentionMetrics();
    })(),
    (async () => {
      if (!canViewAssets || !organizationId) return;
      if (!assetAccess) return;
      const due = await listMaintenanceDue(organizationId, assetAccess.where("view"), todayIsoDate()).catch(() => []);
      maintenanceDue = { due: due.length, overdue: due.filter((m) => m.due.state === "overdue").length };
    })(),
    (async () => {
      if (!canViewStock || !organizationId) return;
      stockAlerts = await loadHomeStockAlerts(organizationId);
    })(),
    (async () => {
      stockRequestsWaiting = await getHomeStockRequests();
    })(),
    (async () => {
      // No permission check: being named as the approver is enough to decide,
      // and without leave.manage only the viewer's own steps are read.
      const [rows, count] = await Promise.all([
        prisma.leaveRequest.findMany({
          where: pendingLeaveWhere,
          orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }],
          take: 8,
          select: {
            id: true,
            requestNumber: true,
            employeeId: true,
            startDate: true,
            endDate: true,
            leaveTypeLabel: true,
            leaveType: { select: { name: true } },
            employee: {
              select: { firstName: true, lastName: true },
            },
          },
        }),
        prisma.leaveRequest.count({ where: pendingLeaveWhere }),
      ]);

      pendingLeaveForMe = rows;
      pendingLeaveCount = count;
    })(),
    (async () => {
      if (!canViewContracts) {
        return;
      }

      const [rows, count, urgentCount] = await Promise.all([
        getHomeContractsExpiring(),
        prisma.employmentContract.count({ where: contractsWhere }),
        prisma.employmentContract.count({
          where: {
            ...contractsWhere,
            endDate: {
              not: null,
              lte: in30Days,
            },
          },
        }),
      ]);

      contractsExpiring = rows;
      contractsExpiringCount = count;
      contractsExpiringUrgentCount = urgentCount;
    })(),
    (async () => {
      if (!canViewContracts) {
        return;
      }

      const [rows, count, soonCount] = await Promise.all([
        getHomeProbationsEnding(),
        prisma.employmentContract.count({ where: probationEndingWhere }),
        prisma.employmentContract.count({
          where: {
            ...probationEndingWhere,
            probationEndDate: { gte: probationDecisionsFromDate, lte: probationWarningEnd },
          },
        }),
      ]);

      probationsEnding = rows;
      probationsEndingCount = count;
      probationsEndingSoonCount = soonCount;
    })(),
    (async () => {
      if (!canDecideProbation) return;
      const todayIso = todayIsoDate();
      const rows = await prisma.employmentProbationDecision.findMany({
        where: {
          outcome: "END",
          voidedAt: null,
          contract: {
            employee: {
              ...staffOnlyEmployeeWhere(),
              ...(organizationId ? { organizationId } : {}),
              isArchived: false,
              employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
            },
          },
          OR: [
            {
              appliedAt: null,
              lastWorkingDay: { lte: probationWarningEnd },
              contract: { isCurrent: true, status: "ACTIVE" },
            },
            // Closed, and not taken on again since: the exit is unfinished.
            {
              appliedAt: { not: null },
              contract: { employee: { contracts: { none: { isCurrent: true, status: "ACTIVE" } } } },
            },
          ],
        },
        orderBy: { lastWorkingDay: "asc" },
        take: 8,
        select: {
          contractId: true,
          lastWorkingDay: true,
          appliedAt: true,
          contract: { select: { employeeId: true, employee: { select: { firstName: true, lastName: true } } } },
        },
      });
      probationLeavers = rows.map((row) => {
        const lastWorkingDay = row.lastWorkingDay!.toISOString().slice(0, 10);
        return {
          contractId: row.contractId,
          employeeId: row.contract.employeeId,
          employeeName: `${row.contract.employee.firstName} ${row.contract.employee.lastName}`,
          lastWorkingDay,
          daysUntilLast: Math.round((Date.parse(lastWorkingDay) - Date.parse(todayIso)) / 86_400_000),
          closed: row.appliedAt !== null,
        };
      });
    })(),
    (async () => {
      if (!canCountOnLeave || !organizationId) {
        return;
      }

      const onLeaveGroups = await prisma.leaveRequest.groupBy({
        by: ["employeeId"],
        where: {
          organizationId,
          employee: staffOnlyEmployeeWhere(),
          status: "APPROVED",
          startDate: { lte: today },
          endDate: { gte: today },
        },
      });
      currentlyOnLeaveCount = onLeaveGroups.length;
    })(),
    (async () => {
      if (!organizationId) return;
      const [mine, unreachable] = await Promise.all([
        getMyLifecycleTasks(),
        capabilities.can("people.manage") ? countUnreachableLifecycleTasks(organizationId) : 0,
      ]);
      myLifecycleTasks = mine
        .filter((task) => asksSomething(task.state))
        .map((task) => ({
          id: task.id,
          kind: task.kind,
          label: task.state === "CHECK" ? `Check: ${task.label}` : task.state === "HR_BLOCKED" ? `Blocked: ${task.label}` : task.label,
          employeeId: task.employeeId,
          employeeName: task.employeeName,
          dueAt: task.dueAt,
          // HR works on the case itself; everyone else from To do.
          href: capabilities.can("people.manage") && task.employeeName ? `/people/employees/${task.employeeId}/lifecycle` : task.href,
        }))
        .sort((x, y) => (x.dueAt ?? "9999").localeCompare(y.dueAt ?? "9999"))
        .slice(0, 12);
      unassignedLifecycleTaskCount = unreachable;
    })(),
    (async () => {
      if (!organizationId) return;
      const [employee, asset] = await Promise.all([
        capabilities.can("people.manage") ? countWaitingDrafts(organizationId, "EMPLOYEE", user.id) : 0,
        isFeatureEnabled("assets").then(async (on) => {
          const access = on ? await getAssetAccess() : null;
          return access ? countAssetDraftsToApprove(access) : 0;
        }),
      ]);
      draftsWaiting.employee = employee;
      draftsWaiting.asset = asset;
    })(),
    (async () => {
      if (!organizationId || !capabilities.can("identity.role.manage")) return;
      const last = await getLastAccessReview(organizationId);
      accessReviewDue = isReviewDue(last?.createdAt ?? null, new Date());
    })(),
    (async () => {
      if (!organizationId || (!canDecidePersonalChanges && !canDecideBankChanges)) return;
      // Not your own: someone else decides changes to your record.
      const notMine = user.employeeId ? { employeeId: { not: user.employeeId } } : {};
      const [personal, bank, listed] = await Promise.all([
        canDecidePersonalChanges
          ? prisma.employeeChangeRequest.count({ where: { organizationId, kind: "PERSONAL", status: "PENDING", ...notMine } })
          : 0,
        canDecideBankChanges
          ? prisma.employeeChangeRequest.count({ where: { organizationId, kind: "BANK", status: "PENDING", ...notMine, requestedByUserId: { not: capabilities.userId } } })
          : 0,
        getHomePersonalChanges(),
      ]);
      changeRequestsWaiting.personal = personal;
      changeRequestsWaiting.bank = bank;
      personalChangeRequests = listed;
    })(),
    (async () => {
      if (!user.employeeId) {
        return;
      }

      vacationForfeitureWarning = await getVacationForfeitureWarningForEmployee(
        user.employeeId,
        today,
      );
    })(),
  ]);

  return {
    userId: user.id,
    userName: `${user.firstName} ${user.lastName}`,
    firstName: user.firstName,
    canApproveLeave: canApproveLeave || pendingLeaveCount > 0 || absenceNotices.length > 0,
    canViewLeave,
    canViewContracts,
    canViewPeople,
    canViewOccasions,
    canViewPayroll,
    canViewAssets,
    canViewLifecycle,
    assetAttention,
    canViewStock,
    canReceiveStock: canViewStock && capabilities.can("inventory.receive"),
    stockAlerts,
    stockRequestsWaiting,
    maintenanceDue,
    currentlyOnLeaveCount,
    pendingLeaveCount,
    absenceNotices: absenceNotices.map(({ id, employeeId, employeeName, from, reason }) => ({ id, employeeId, employeeName, from, reason })),
    sickCaseAlerts,
    expiringDocuments,
    pendingLeaveForMe: pendingLeaveForMe.map((request) => ({
      id: request.id,
      requestNumber: request.requestNumber,
      employeeId: request.employeeId,
      employeeName: `${request.employee.firstName} ${request.employee.lastName}`,
      leaveTypeName: leaveRequestTypeName(request),
      startDate: request.startDate.toISOString().slice(0, 10),
      endDate: request.endDate.toISOString().slice(0, 10),
    })),
    contractsExpiringCount,
    contractsExpiringUrgentCount,
    contractsExpiring,
    probationLeavers,
    canDecideProbation,
    probationsEndingCount,
    probationsEndingSoonCount,
    probationWarningDays,
    probationsEnding,
    vacationForfeitureWarning,
    changeRequestsWaiting,
    personalChangeRequests,
    accessReviewDue,
    draftsWaiting,
    myLifecycleTasks,
    unassignedLifecycleTaskCount,
  };
});
