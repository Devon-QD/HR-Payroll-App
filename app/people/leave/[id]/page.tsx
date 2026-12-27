import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeaveRequestDetailView } from "@/src/modules/hr/components/leave-request-detail";
import {
  getLeaveApproverBalanceContext,
  getLeaveOverlap,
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
import { ClipboardCheck } from "lucide-react";
import { CalmCard } from "@/src/components/record/detail";
import { DutyCard } from "@/src/modules/hr/components/duty-card";
import { CallBackForm, EarlyReturnButton, StartDutyButton } from "@/src/modules/hr/components/duty-form";
import { getDutyFor } from "@/src/modules/hr/data/get-duty-sign-offs";
import { leaveDutyState, mayRecall, mayStart } from "@/src/modules/hr/services/duty-sign-offs";
import { todayIsoDate } from "@/src/lib/today";
import { dutyViewer } from "@/src/modules/hr/lib/duty-access";
import { addIsoDays } from "@/src/modules/hr/lib/whos-out-live";
import { getLeaveCorrectionLinks } from "@/src/modules/workflow/data/get-leave-correction-links";
import { getLeaveWorkflowTimeline } from "@/src/modules/workflow/data/get-leave-workflow-timeline";
import { WorkInjuryCard } from "@/src/modules/hr/components/work-injury-card";
import { getWorkInjury, WORK_INJURY_LABELS } from "@/src/modules/hr/data/work-injury";

export const metadata: Metadata = {
  title: "Leave request",
};

export const dynamic = "force-dynamic";

/** Statuses where "Sent to …" is still true, so an old link never shows it late. */
const LEAVE_WAITING = new Set(["SUBMITTED", "PENDING_APPROVAL", "MANAGER_APPROVED", "AWAITING_ACKNOWLEDGEMENT"]);

export default async function LeaveRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{ sent?: string }>;
}) {
  const [{ id }, { sent }] = await Promise.all([params, searchParams]);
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
    requestedQuantity: request.balanceQuantity,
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
  // The earlier engine's timeline carries these links itself.
  const correctionLinks = governed ? await getLeaveCorrectionLinks(viewerOrganizationId, request.id) : null;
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

  const iso = (value: string) => value.slice(0, 10);
  const overlapOf = (from: string, to: string) =>
    getLeaveOverlap({ organizationId: viewerOrganizationId, employeeId: request.employeeId, from: iso(from), to: iso(to), excludeRequestId: request.id });
  const pendingChange = changes?.pending ?? null;
  const [overlap, changeOverlap] = await Promise.all([
    showApproverContext ? overlapOf(request.startDate, request.endDate) : null,
    // Only new dates can clash with anybody. The person asking is not an officer here.
    pendingChange?.newFrom && pendingChange.newTo && !request.isOwner ? overlapOf(pendingChange.newFrom, pendingChange.newTo) : null,
  ]);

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

  const injury = capabilities ? await getWorkInjury(capabilities, viewerOrganizationId, request.id) : null;
  const dutySeen = request.isOwner || (capabilities?.canAny("leave.manage", "people.manage") ?? false);
  const dutyActor = capabilities ? { ...dutyViewer(capabilities, "LEAVE"), organizationId: viewerOrganizationId } : null;
  const [dutyState, dutyForm, recall, start] = await Promise.all([
    leaveDutyState(viewerOrganizationId, request.id),
    getDutyFor(viewerOrganizationId, { leaveRequestId: request.id }),
    dutyActor ? mayRecall(dutyActor, request.id) : false,
    dutyActor ? mayStart(dutyActor, { leaveRequestId: request.id }) : false,
  ]);
  // From the second day of the leave, and never a day that has passed.
  const recallFrom = [todayIsoDate(), addIsoDays(request.startDate.slice(0, 10), 1)].sort().at(-1)!;
  const callBack = recall ? <CallBackForm leaveRequestId={request.id} min={recallFrom} max={request.endDate.slice(0, 10)} /> : null;

  return (
    <>
      <BreadcrumbRecordName href={`/people/leave/${request.id}`} name={`${request.leaveTypeName} · ${request.employeeName}`} />
      {injury ? <div className="mb-4"><WorkInjuryCard report={injury} statusLabel={WORK_INJURY_LABELS[injury.status]} /></div> : null}
      <LeaveRequestDetailView
        request={request}
        justSent={sent === "1" && LEAVE_WAITING.has(request.status)}
        caseHref={request.sick?.caseId && (canManageLeave || capabilities?.can("leave.medical.view")) ? `/people/leave/sick-cases/${request.sick.caseId}` : null}
        coverOptions={coverOptions}
        duty={{
          replaces: dutyState.replaces,
          card: dutyForm ? <DutyCard form={dutyForm} canOpen={dutySeen || dutyForm.supervisorUserId === capabilities?.userId}>{callBack}</DutyCard> : (dutyState.early && dutySeen) || callBack || start ? (
            <CalmCard icon={ClipboardCheck} title="Resumption of duty">
              <div className="space-y-3 text-sm"><p>{start ? "No form was needed under the rules for this leave." : "The form to sign starts by itself on the first day back."}</p>
                <div className="flex flex-wrap items-start gap-3">
                  {dutyState.early && dutySeen ? <EarlyReturnButton leaveRequestId={request.id} own={request.isOwner} /> : null}
                  {callBack}
                  {start ? <StartDutyButton subject={{ leaveRequestId: request.id }} label="Start a form" /> : null}
                </div>
              </div>
            </CalmCard>
          ) : null,
        }}
        pendingChange={changes?.pending ? <PendingLeaveChange leaveRequestId={request.id} change={changes.pending} people={changePeople} mayWithdraw={changes.mayWithdraw} overlap={changeOverlap} mayOpenLeave={canManageLeave} /> : null}
        changes={changes ? (
          <>
            {changes.changeDates ? <ChangeDatesCard key={`${changes.changeDates.from}${changes.changeDates.to}`} leaveRequestId={request.id} {...changes.changeDates} /> : null}
            <PastLeaveChanges changes={changes.past} />
          </>
        ) : null}
        timeline={timeline}
        governed={governed}
        governedContext={governedContext}
        correctionLinks={correctionLinks}
        balanceContext={balance}
        approverContext={
          showApproverContext
            ? { overlap, balance, staffingChange, mayOpenLeave: canManageLeave }
            : null
        }
      />
    </>
  );
}
