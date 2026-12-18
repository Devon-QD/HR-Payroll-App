"use server";

import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getGovernedRequest, type GovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { getLeaveApproverBalanceContext } from "@/src/modules/hr/data/get-leave-calendar";
import { getLeaveRequestDetail } from "@/src/modules/hr/data/get-leave-requests";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { canUseRegistryForAuthority } from "@/src/modules/hr/data/can-use-registry-for-authority";
import { getEmploymentContractProfile } from "@/src/modules/hr/data/get-employment-contracts";
import { getProbationDecisions } from "@/src/modules/hr/data/get-probation-decisions";
import {
  homeDecisionChangeId,
  homeDecisionContractId,
  homeDecisionLeaveId,
  homeDecisionProbationId,
  homeDecisionTaskId,
} from "@/src/core/dashboard/home-decision-model";
import { getPendingPersonalChange, type ChangeRequestRow } from "@/src/modules/hr/data/get-employee-change-requests";
import { getMyLifecycleTasks, type MyLifecycleTask } from "@/src/modules/hr/data/get-my-lifecycle-tasks";
import { OPEN_LEAVING_STATUSES, RENEWAL_IN_PROGRESS_STATUSES } from "@/src/core/dashboard/contract-end-rules";

export type HomeLeaveDecision = {
  kind: "leave";
  leaveRequestId: string;
  href: string;
  employeeName: string;
  positionTitle: string | null;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  requestedQuantity: string;
  unitLabel: string | null;
  availableBalance: string | null;
  availableAfterApprove: string | null;
  reason: string | null;
  employeeComment: string | null;
  /** Asked at short notice: why, and the days of notice given. */
  shortNoticeReason: string | null;
  shortNoticeDaysGiven: number | null;
  attachmentCount: number;
  act: NonNullable<GovernedRequest["act"]>;
};

export type HomeProbationDecision = {
  kind: "probation";
  href: string;
  positionTitle: string;
  probationEndDate: string;
  today: string;
  canUseRegistry: boolean;
  contract: {
    id: string;
    employeeId: string;
    employeeName: string;
    employeeNumber: string;
    startDate: string;
    endDate: string | null;
    probationEndDate: string;
    updatedAt: string;
  };
};

export type HomeChangeDecision = {
  kind: "change";
  href: string;
  row: ChangeRequestRow;
  viewerUserId: string;
  viewerEmployeeId: string | null;
};

export type HomeTaskDecision = { kind: "task"; href: string; task: MyLifecycleTask };

export type HomeContractDecision = {
  kind: "contract";
  href: string;
  today: string;
  renewHref: string;
  /** Starting their leaving needs people.manage; closing needs contracts or people. */
  canStartLeaving: boolean;
  leaving: { href: string; lastWorkingDate: string | null } | null;
  renewal: { href: string; status: string } | null;
  contract: {
    id: string;
    employeeId: string;
    employeeName: string;
    employeeNumber: string;
    jobTitle: string;
    startDate: string;
    endDate: string;
    updatedAt: string;
  };
};

/** Nothing to decide here: the item opens its own page instead. */
export type HomeDecisionResult =
  | HomeLeaveDecision
  | HomeProbationDecision
  | HomeChangeDecision
  | HomeTaskDecision
  | HomeContractDecision
  | { kind: "page" };

/**
 * What Home's side panel needs to sign one leave step without leaving Home.
 * It reads through the leave page's own checks, so it shows nothing that
 * page would not, and the engine checks the right to act again on signing.
 * Anything else (older engine, someone else's step) opens the full page.
 */
export async function loadHomeDecision(itemId: string, employeeId?: string): Promise<HomeDecisionResult> {
  const contractId = homeDecisionProbationId(itemId);
  if (contractId && employeeId) return loadProbationDecision(employeeId, contractId);
  const changeId = homeDecisionChangeId(itemId);
  if (changeId) return loadChangeDecision(changeId);
  const endingId = homeDecisionContractId(itemId);
  if (endingId && employeeId) return loadContractDecision(employeeId, endingId);
  const taskId = homeDecisionTaskId(itemId);
  if (taskId) return loadTaskDecision(taskId);
  const leaveRequestId = homeDecisionLeaveId(itemId);
  if (!leaveRequestId) return { kind: "page" };
  try {
    const request = await getLeaveRequestDetail(leaveRequestId);
    const capabilities = await getUserCapabilities();
    if (!request || !capabilities) return { kind: "page" };
    const organizationId = await requireSessionOrganizationId();
    const governed = await getGovernedRequest(
      { userId: capabilities.userId, organizationId, permissions: capabilities.permissions },
      "LeaveRequest",
      request.id,
      false,
    );
    if (!governed?.act) return { kind: "page" };
    const balance = await getLeaveApproverBalanceContext({
      leaveBalanceId: request.leaveBalanceId,
      employeeId: request.employeeId,
      contractId: request.contractId,
      leaveTypeCategory: request.leaveTypeCategory,
      leaveTypeName: request.leaveTypeName,
      leaveTypeCode: request.leaveTypeCode,
      startDate: request.startDate,
      requestedQuantity: request.requestedQuantity,
    }).catch(() => null);
    return {
      kind: "leave",
      leaveRequestId: request.id,
      href: `/people/leave/${request.id}`,
      employeeName: request.employeeName,
      positionTitle: request.positionTitle ?? null,
      leaveTypeName: request.leaveTypeName,
      startDate: request.startDate,
      endDate: request.endDate,
      requestedQuantity: request.requestedQuantity,
      unitLabel: balance?.unitLabel ?? null,
      availableBalance: balance?.availableBalance ?? null,
      availableAfterApprove: balance?.availableAfterApprove ?? null,
      reason: request.reason,
      employeeComment: request.employeeComment,
      shortNoticeReason: request.shortNoticeReason ?? null,
      shortNoticeDaysGiven: request.shortNoticeDaysGiven ?? null,
      attachmentCount: request.attachments.length,
      act: governed.act,
    };
  } catch {
    // Not allowed, or gone: the full page explains which.
    return { kind: "page" };
  }
}

/**
 * A probation ending, with the same checks as the decision page: contracts or
 * people managers only, a current active contract in this organisation with a
 * probation end, and no final decision yet. The save action checks again.
 */
async function loadProbationDecision(employeeId: string, contractId: string): Promise<HomeDecisionResult> {
  try {
    const capabilities = await getUserCapabilities();
    if (!capabilities?.canAny("people.manage", "contracts.manage")) return { kind: "page" };
    const organizationId = await requireSessionOrganizationId();
    const inOrganization = await prisma.employee.count({ where: { id: employeeId, organizationId, ...staffOnlyEmployeeWhere() } });
    if (!inOrganization) return { kind: "page" };
    const contract = await getEmploymentContractProfile(employeeId, contractId);
    if (!contract || !contract.isCurrent || contract.status !== "ACTIVE" || !contract.probationEndDate) {
      return { kind: "page" };
    }
    const decisions = await getProbationDecisions(contractId);
    if (decisions.some((row) => !row.withdrawn && row.outcome !== "EXTEND")) return { kind: "page" };
    return {
      kind: "probation",
      href: `/people/employees/${employeeId}/contracts/${contractId}/probation`,
      positionTitle: contract.jobTitle,
      probationEndDate: contract.probationEndDate,
      today: todayIsoDate(),
      canUseRegistry: await canUseRegistryForAuthority(),
      contract: {
        id: contract.id,
        employeeId,
        employeeName: `${contract.employee.firstName} ${contract.employee.lastName}`,
        employeeNumber: contract.employee.employeeNumber,
        startDate: contract.startDate,
        endDate: contract.endDate,
        probationEndDate: contract.probationEndDate,
        updatedAt: contract.updatedAt,
      },
    };
  } catch {
    return { kind: "page" };
  }
}

/**
 * A current contract with an end date, with the contract page's own checks:
 * contracts or people managers, this organisation, current and active.
 * It shows whether a renewal or their leaving is already under way, so the
 * card never offers to do either twice. Each action checks again.
 */
async function loadContractDecision(employeeId: string, contractId: string): Promise<HomeDecisionResult> {
  try {
    const capabilities = await getUserCapabilities();
    if (!capabilities?.canAny("people.manage", "contracts.manage")) return { kind: "page" };
    const organizationId = await requireSessionOrganizationId();
    const inOrganization = await prisma.employee.count({ where: { id: employeeId, organizationId, ...staffOnlyEmployeeWhere() } });
    if (!inOrganization) return { kind: "page" };
    const contract = await getEmploymentContractProfile(employeeId, contractId);
    if (!contract || !contract.isCurrent || contract.status !== "ACTIVE" || !contract.endDate) return { kind: "page" };
    const [leavingCase, renewal] = await Promise.all([
      prisma.employeeOffboardingCase.findFirst({
        where: { employeeId, organizationId, status: { in: [...OPEN_LEAVING_STATUSES] } },
        select: { id: true, lastWorkingDate: true },
      }),
      prisma.employmentContract.findFirst({
        where: {
          sourceContractId: contractId,
          employeeId,
          changeType: { in: ["RENEWAL", "EXTENSION"] },
          status: { in: [...RENEWAL_IN_PROGRESS_STATUSES] },
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true },
      }),
    ]);
    const base = `/people/employees/${employeeId}/contracts/${contractId}`;
    return {
      kind: "contract",
      href: base,
      today: todayIsoDate(),
      renewHref: `${base}/renew`,
      canStartLeaving: capabilities.can("people.manage"),
      leaving: leavingCase
        ? {
            href: `/people/employees/${employeeId}/lifecycle`,
            lastWorkingDate: leavingCase.lastWorkingDate?.toISOString().slice(0, 10) ?? null,
          }
        : null,
      renewal: renewal
        ? { href: `/people/employees/${employeeId}/contracts/${renewal.id}`, status: renewal.status }
        : null,
      contract: {
        id: contract.id,
        employeeId,
        employeeName: `${contract.employee.firstName} ${contract.employee.lastName}`,
        employeeNumber: contract.employee.employeeNumber,
        jobTitle: contract.jobTitle,
        startDate: contract.startDate,
        endDate: contract.endDate,
        updatedAt: contract.updatedAt,
      },
    };
  } catch {
    return { kind: "page" };
  }
}

/**
 * A personal details change, read as Change requests shows it: people
 * managers only, this organisation, still waiting. Never your own record.
 * The decide action checks all of this again.
 */
async function loadChangeDecision(requestId: string): Promise<HomeDecisionResult> {
  try {
    const capabilities = await getUserCapabilities();
    if (!capabilities?.can("people.manage")) return { kind: "page" };
    const organizationId = await requireSessionOrganizationId();
    const row = await getPendingPersonalChange(organizationId, requestId);
    if (!row) return { kind: "page" };
    const own = row.requestedByUserId === capabilities.userId || row.employee.id === capabilities.employeeId;
    if (own) return { kind: "page" };
    return {
      kind: "change",
      href: "/people/change-requests",
      row,
      viewerUserId: capabilities.userId,
      viewerEmployeeId: capabilities.employeeId ?? null,
    };
  } catch {
    return { kind: "page" };
  }
}

/** A joining or leaving task, from the same list as To do: only ever your own. */
async function loadTaskDecision(taskId: string): Promise<HomeDecisionResult> {
  try {
    const task = (await getMyLifecycleTasks()).find((row) => row.id === taskId);
    if (!task || task.state === "DONE") return { kind: "page" };
    return { kind: "task", href: task.href, task };
  } catch {
    return { kind: "page" };
  }
}
