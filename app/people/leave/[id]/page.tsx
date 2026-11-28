import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeaveRequestDetailView } from "@/src/modules/hr/components/leave-request-detail";
import {
  getLeaveApproverBalanceContext,
  getLeaveOverlapHints,
} from "@/src/modules/hr/data/get-leave-calendar";
import { getLeaveRequestDetail } from "@/src/modules/hr/data/get-leave-requests";

export const metadata: Metadata = {
  title: "Leave Request",
};

export const dynamic = "force-dynamic";

export default async function LeaveRequestPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  const { id } = await params;
  const request = await getLeaveRequestDetail(id);

  if (!request) {
    notFound();
  }

  const showApproverContext =
    request.canDecide ||
    request.canAcknowledge ||
    request.status === "PENDING_APPROVAL" ||
    request.status === "MANAGER_APPROVED" ||
    request.status === "AWAITING_ACKNOWLEDGEMENT" ||
    request.status === "SUBMITTED";

  const organizationId = showApproverContext
    ? await requireSessionOrganizationId()
    : null;

  const [overlapHints, balance] = showApproverContext && organizationId
    ? await Promise.all([
        getLeaveOverlapHints({
          employeeId: request.employeeId,
          startDate: request.startDate,
          endDate: request.endDate,
          organizationId,
          excludeRequestId: request.id,
        }),
        getLeaveApproverBalanceContext({
          leaveBalanceId: request.leaveBalanceId,
          requestedQuantity: request.requestedQuantity,
          leaveTypeName: request.leaveTypeName,
          leaveTypeCode: request.leaveTypeCode,
        }),
      ])
    : [[], null];

  return (
    <LeaveRequestDetailView
      request={request}
      approverContext={
        showApproverContext
          ? { overlapHints, balance }
          : null
      }
    />
  );
}
