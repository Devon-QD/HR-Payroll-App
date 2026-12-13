import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeaveRequestDetailView } from "@/src/modules/hr/components/leave-request-detail";
import {
  getLeaveApproverBalanceContext,
  getLeaveOverlapHints,
} from "@/src/modules/hr/data/get-leave-calendar";
import { getLeaveRequestDetail } from "@/src/modules/hr/data/get-leave-requests";
import {
  buildStaffingSnapshot,
  staffingChangeSentence,
  type StaffingSnapshot,
} from "@/src/modules/hr/lib/leave-staffing-snapshot";
import { getLeaveCoverOptions } from "@/src/modules/hr/data/leave-cover";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { ChangeDatesCard } from "@/src/modules/governance/components/leave-change-section";
import { PastLeaveChanges, PendingLeaveChange } from "@/src/modules/governance/components/leave-change-view";
import { getLeaveChanges } from "@/src/modules/governance/data/leave-changes";
import { getGovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { governedLeaveContext } from "@/src/modules/governance/data/leave-context";
import { getLeaveWorkflowTimeline } from "@/src/modules/workflow/data/get-leave-workflow-timeline";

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

  const balance = await getLeaveApproverBalanceContext({
    leaveBalanceId: request.leaveBalanceId,
    employeeId: request.employeeId,
    contractId: request.contractId,
    leaveTypeCategory: request.leaveTypeCategory,
    leaveTypeName: request.leaveTypeName,
    leaveTypeCode: request.leaveTypeCode,
    startDate: request.startDate,
    requestedQuantity: request.requestedQuantity,
  });

  // getLeaveRequestDetail already limited the viewer to participants / HR.
  const capabilities = await getUserCapabilities();
  const viewerOrganizationId = await requireSessionOrganizationId();
  const canManageLeave = capabilities?.can("leave.manage") ?? false;
  const governed = capabilities
    ? await getGovernedRequest(
        { userId: capabilities.userId, organizationId: viewerOrganizationId, permissions: capabilities.permissions },
        "LeaveRequest",
        request.id,
        canManageLeave && !request.isOwner,
      )
    : null;
  const governedContext =
    governed && (governed.act || (canManageLeave && !request.isOwner))
      ? await governedLeaveContext(viewerOrganizationId, request.id, governed.canReassign)
      : null;
  const timeline = governed ? null : await getLeaveWorkflowTimeline({
    leaveRequestId: request.id,
    canManageLeave: capabilities?.can("leave.manage") ?? false,
  });

  const changes = capabilities
    ? await getLeaveChanges(
        { userId: capabilities.userId, organizationId: viewerOrganizationId, permissions: capabilities.permissions },
        request.id,
        { mayChange: request.isOwner || canManageLeave, canReassign: canManageLeave && !request.isOwner },
      )
    : null;
  const changePeople = changes?.pending?.workflow?.canReassign
    ? ((await governedLeaveContext(viewerOrganizationId, request.id, true))?.people ?? [])
    : [];

  const overlapHints =
    showApproverContext && organizationId
      ? await getLeaveOverlapHints({
          employeeId: request.employeeId,
          startDate: request.startDate,
          endDate: request.endDate,
          organizationId,
          excludeRequestId: request.id,
        })
      : [];

  const previousStaffing = [
    ...request.approvalSteps.map((step) => step.staffingSnapshot),
    ...request.acknowledgements.map((item) => item.staffingSnapshot),
  ]
    .filter((snapshot): snapshot is StaffingSnapshot => snapshot !== null)
    .sort((left, right) => left.capturedAt.localeCompare(right.capturedAt))
    .at(-1) ?? null;
  const staffingChange = staffingChangeSentence(
    previousStaffing,
    buildStaffingSnapshot({
      capturedAt: new Date().toISOString(),
      overlaps: overlapHints.map((hint) => ({
        employeeName: hint.employeeName,
        status: hint.status,
        startDate: hint.startDate,
        endDate: hint.endDate,
      })),
    }),
  );

  const coverOptions = request.canChangeCover
    ? await getLeaveCoverOptions({
        organizationId: await requireSessionOrganizationId(),
        employeeId: request.employeeId,
      })
    : null;

  return (
    <>
      <BreadcrumbRecordName href={`/people/leave/${request.id}`} name={`${request.leaveTypeName} · ${request.employeeName}`} />
      {changes?.pending ? <PendingLeaveChange leaveRequestId={request.id} change={changes.pending} people={changePeople} mayWithdraw={changes.mayWithdraw} /> : null}
      <LeaveRequestDetailView
        request={request}
        coverOptions={coverOptions}
        timeline={timeline}
        governed={governed}
        governedContext={governedContext}
        balanceContext={balance}
        approverContext={
          showApproverContext
            ? { overlapHints, balance, staffingChange }
            : null
        }
      />
      {changes && (changes.changeDates || changes.past.length > 0) ? (
        <div className="mt-4 space-y-4">
          {changes.changeDates ? <ChangeDatesCard key={`${changes.changeDates.from}${changes.changeDates.to}`} leaveRequestId={request.id} {...changes.changeDates} /> : null}
          <PastLeaveChanges changes={changes.past} />
        </div>
      ) : null}
    </>
  );
}
