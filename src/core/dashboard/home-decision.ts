"use server";

import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getGovernedRequest, type GovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { getLeaveApproverBalanceContext } from "@/src/modules/hr/data/get-leave-calendar";
import { getLeaveRequestDetail } from "@/src/modules/hr/data/get-leave-requests";
import { homeDecisionLeaveId } from "@/src/core/dashboard/home-decision-model";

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
  attachmentCount: number;
  act: NonNullable<GovernedRequest["act"]>;
};

/** Nothing to decide here: the item opens its own page instead. */
export type HomeDecisionResult = HomeLeaveDecision | { kind: "page" };

/**
 * What Home's side panel needs to sign one leave step without leaving Home.
 * It reads through the leave page's own checks, so it shows nothing that
 * page would not, and the engine checks the right to act again on signing.
 * Anything else (older engine, someone else's step) opens the full page.
 */
export async function loadHomeDecision(itemId: string): Promise<HomeDecisionResult> {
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
      attachmentCount: request.attachments.length,
      act: governed.act,
    };
  } catch {
    // Not allowed, or gone: the full page explains which.
    return { kind: "page" };
  }
}
