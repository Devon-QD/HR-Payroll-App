import type { ReactNode } from "react";
import { leaveEventLine } from "@/src/modules/hr/lib/leave-event";
import { SickLeaveRequestCard } from "@/src/modules/hr/components/sick-leave-request-card";
import Link from "next/link";
import {
  CalendarDays,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Download,
  FileText,
  GitBranch,
  PencilLine,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListFrame } from "@/src/components/layout/page-section";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { RecordBand, RecordBandChip, type RecordChipTone } from "@/src/components/record/record-band";
import { RecordShell } from "@/src/components/record/record-shell";
import {
  CalmCard,
  DetailItem,
  DetailList,
  QuickFact,
  QuickFactPerson,
  QuickFacts,
  QuickFactsGroup,
} from "@/src/components/record/detail";
import { leaveStatusBadgeVariant } from "@/src/config/ui-colors";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { personInitialsFromDisplayName } from "@/src/lib/person-initials";
import { cn } from "@/lib/utils";
import { LeaveAcknowledgeForm } from "@/src/modules/hr/components/leave-acknowledge-form";
import { ConfirmReturnToDutyForm } from "@/src/modules/hr/components/confirm-return-to-duty-form";
import { LeaveApproverDecisionPanel } from "@/src/modules/hr/components/leave-approver-decision-panel";
import { LeaveDecisionForm } from "@/src/modules/hr/components/leave-decision-form";
import { LeaveLifecycleActions } from "@/src/modules/hr/components/leave-lifecycle-actions";
import { LeaveCoverField } from "@/src/modules/hr/components/leave-cover-field";
import type { LeaveCoverOption } from "@/src/modules/hr/data/leave-cover";
import { LeavePhysicalDocumentForm } from "@/src/modules/hr/components/leave-physical-document-form";
import { AddLeaveDocumentForm, WaiveLeaveDocumentForm } from "@/src/modules/hr/components/leave-document-actions";
import { LEAVE_MISSING_DOCUMENT_LABELS } from "@/src/modules/hr/lib/leave-document-rules";
import { LeaveRequestDeleteAction } from "@/src/modules/hr/components/leave-request-delete-action";
import type { LeaveApproverBalanceContext } from "@/src/modules/hr/data/get-leave-calendar";
import type { LeaveOverlap } from "@/src/modules/hr/lib/leave-overlap";
import type { LeaveRequestDetail } from "@/src/modules/hr/data/get-leave-requests";
import { LeaveReturnAction } from "@/src/modules/workflow/components/leave-return-action";
import { DecisionForm } from "@/src/modules/governance/components/decision-forms";
import { RequestProgress } from "@/src/modules/governance/components/request-progress";
import { progressOf } from "@/src/modules/governance/lib/progress";
import { GovernedRequestSection } from "@/src/modules/governance/components/governed-request-section";
import type { GovernedLeaveContext } from "@/src/modules/governance/data/leave-context";
import type { GovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { LeaveCorrectionLinksText, LeaveWorkflowTimelineSection } from "@/src/modules/workflow/components/leave-workflow-timeline";
import type { LeaveCorrectionLinks } from "@/src/modules/workflow/lib/leave-correction-links";
import type { LeaveWorkflowTimeline } from "@/src/modules/workflow/data/get-leave-workflow-timeline";
import { PEOPLE_SHELL_SIZE } from "@/src/modules/hr/lib/people-shell";
import { leaveStatusLabel } from "@/src/modules/hr/lib/leave-status-label";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatDate(value: string): string {
  return formatDisplayDate(value);
}

function formatDateTime(value: string): string {
  return formatDisplayDateTime(value);
}

function formatQuantity(value: string): string {
  return new Intl.NumberFormat("en-TT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function formatFileSize(bytes: number | null): string {
  if (bytes == null || bytes <= 0) {
    return "";
  }

  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function statusTone(status: string): RecordChipTone {
  switch (leaveStatusBadgeVariant(status)) {
    case "success":
      return "success";
    case "warning":
      return "warning";
    case "destructive":
      return "danger";
    default:
      return "neutral";
  }
}

type PipelineItem = {
  key: string;
  title: string;
  meta: string | null;
  comment: string | null;
  status: string;
  at: string | null;
};

function buildPipeline(request: LeaveRequestDetail): PipelineItem[] {
  const items: PipelineItem[] = [];

  for (const item of request.acknowledgements) {
    items.push({
      key: `ack-${item.id}`,
      title:
        item.acknowledgerName ??
        item.positionTitle ??
        "Leave acknowledgement",
      meta: item.positionTitle,
      comment: item.comment,
      status: item.status,
      at: item.acknowledgedAt,
    });
  }

  for (const step of request.approvalSteps) {
    const isHrStep =
      step.stepNumber > 1 &&
      !step.approverName &&
      !step.approverPositionTitle;
    items.push({
      key: `step-${step.id}`,
      title: isHrStep
        ? "HR confirmation"
        : (step.approverName ??
          step.approverPositionTitle ??
          `Step ${step.stepNumber}`),
      meta: isHrStep
        ? "Anyone with leave management access"
        : [step.approverName ? step.approverPositionTitle : null, step.approverEmail]
            .filter(Boolean)
            .join(" · ") || "Approver",
      comment: step.decisionComment,
      status: step.status,
      at: step.decidedAt,
    });
  }

  return items;
}

function pipelineStepTone(status: string): string {
  const normalized = status.toUpperCase();
  if (
    normalized === "APPROVED" ||
    normalized === "ACKNOWLEDGED" ||
    normalized === "COMPLETED"
  ) {
    return "border-success/40 bg-success/10 text-success";
  }
  if (
    normalized === "REJECTED" ||
    normalized === "CANCELLED" ||
    normalized === "WITHDRAWN"
  ) {
    return "border-destructive/40 bg-destructive/10 text-destructive";
  }
  if (normalized === "PENDING" || normalized === "IN_PROGRESS") {
    return "border-primary/30 bg-primary/10 text-primary";
  }
  return "border-border/60 bg-muted/40 text-muted-foreground";
}

function resolveNextAction(args: {
  request: LeaveRequestDetail;
  pipeline: PipelineItem[];
  needsAction: boolean;
}): { title: string; detail: string } {
  const { request, pipeline, needsAction } = args;
  const pending = pipeline.find(
    (item) => item.status.toUpperCase() === "PENDING",
  );
  const status = request.status.toUpperCase();
  const recording = request.leaveTypeCategory.toUpperCase() === "SICK";

  if (needsAction) {
    if (request.canAcknowledge && request.canDecide) {
      return {
        title: "Your action required",
        detail: "Acknowledge, then decide on this request.",
      };
    }
    if (request.canAcknowledge) {
      return {
        title: recording ? "Record this absence" : "Your acknowledgement needed",
        detail: pending
          ? `Waiting on you as ${pending.title}.`
          : recording
            ? "Confirm the absence so HR can record it."
            : "Confirm you have seen this request.",
      };
    }
    return {
      title:
        request.decisionMode === "hr"
          ? recording
            ? "Record this absence"
            : "Your HR confirmation needed"
          : "Your approval needed",
      detail: pending
        ? `Waiting on you as ${pending.title}.`
        : recording
          ? "Record the days taken and the balance left."
          : "Approve or reject this leave request.",
    };
  }

  if (status === "RECEIVED" || (recording && status === "APPROVED")) {
    return {
      title: "Recorded",
      detail: request.finalDecisionByName
        ? `HR recorded this absence. Finished by ${request.finalDecisionByName}.`
        : "HR has recorded this absence.",
    };
  }

  if (status === "APPROVED") {
    return {
      title: "Approved",
      detail: request.finalDecisionByName
        ? `Finalized by ${request.finalDecisionByName}.`
        : "Leave is approved and on the calendar.",
    };
  }
  if (status === "REJECTED") {
    return {
      title: "Not approved",
      detail: request.finalDecisionByName
        ? `${request.finalDecisionByName} did not approve this request.`
        : "This request was not approved.",
    };
  }
  if (status === "WITHDRAWN") {
    return { title: "Withdrawn", detail: "The requester pulled this back." };
  }
  if (status === "RETURNED") {
    return {
      title: "Returned for correction",
      detail: request.canResubmit
        ? "Correct the request and submit it again. Your reserved days were released."
        : "Sent back to the employee to correct and resubmit.",
    };
  }
  if (status === "CANCELLED") {
    return {
      title: "Cancelled",
      detail: "Approved leave was cancelled before it started.",
    };
  }

  if (pending) {
    return {
      title: recording
        ? `Waiting to be recorded by ${pending.title}`
        : `Waiting on ${pending.title}`,
      detail: pending.meta ?? "Next step in the leave workflow.",
    };
  }

  return {
    title: label(request.status),
    detail: "No further action on this request.",
  };
}

function DisclosureSection({
  id,
  title,
  summary,
  children,
}: {
  id: string;
  title: string;
  summary?: string;
  children: ReactNode;
}) {
  return (
    <details className="nx-calm-card group">
      <summary
        className={cn(
          "flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-sm py-0.5 outline-none marker:content-none",
          "focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
            aria-hidden
          />
          <h2 id={id} className="nx-calm-card-title">
            {title}
          </h2>
        </span>
        {summary ? (
          <span className="text-xs text-muted-foreground">{summary}</span>
        ) : null}
      </summary>
      <div className="mt-3 space-y-3 sm:pl-6">{children}</div>
    </details>
  );
}

export function LeaveRequestDetailView({
  request,
  balanceContext = null,
  approverContext = null,
  timeline = null,
  governed = null,
  governedContext = null,
  correctionLinks = null,
  coverOptions = null,
  justSent = false,
  pendingChange = null,
  changes = null,
  duty = null,
  workInjury = null,
  caseHref = null,
}: {
  request: LeaveRequestDetail;
  /** The sick leave case page, for those who may open it. */
  caseHref?: string | null;
  /** The request was sent a moment ago: say so, and who has it now. */
  justSent?: boolean;
  /** A change waiting on this leave, shown first. */
  pendingChange?: ReactNode;
  /** What was said about work causing it. Only for the person and HR. */
  workInjury?: ReactNode;
  /** Asking for new dates, and earlier changes. */
  changes?: ReactNode;
  /** Assumption of duty: its state on this leave, and whether it takes the place of the plain confirmation. */
  duty?: { replaces: boolean; card: ReactNode } | null;
  /** Colleagues to choose from; given only when the viewer may change the cover. */
  coverOptions?: LeaveCoverOption[] | null;
  /** Workflow engine route + history; replaces the step list when given. */
  timeline?: LeaveWorkflowTimeline | null;
  /** Set when the governance engine decides this request. */
  governed?: GovernedRequest | null;
  governedContext?: GovernedLeaveContext | null;
  /** The returned request this corrects, and its replacement (Workflow Studio routes). */
  correctionLinks?: LeaveCorrectionLinks | null;
  /** Year-scoped entitlement for everyone viewing the request. */
  balanceContext?: LeaveApproverBalanceContext | null;
  approverContext?: {
    staffingChange?: string | null;
    overlap: LeaveOverlap | null;
    mayOpenLeave: boolean;
    balance: LeaveApproverBalanceContext | null;
  } | null;
}) {
  const dayLabel = Number(request.requestedQuantity) === 1 ? "day" : "days";
  const dateRange = `${formatDate(request.startDate)} – ${formatDate(request.endDate)}`;
  const pipeline = buildPipeline(request);
  const needsAction = request.canAcknowledge || request.canDecide || Boolean(governed?.act);
  const showLifecycle = request.canWithdraw || request.canCancel;
  const showDocumentation =
    request.documentRequired ||
    request.hasDigitalAttachment ||
    request.physicalDocumentReceived;
  const documentationSummary = !request.documentRequired
    ? request.hasDigitalAttachment || request.physicalDocumentReceived
      ? "Optional proof on file"
      : null
    : request.documentSatisfied
      ? [
          request.hasDigitalAttachment ? "Uploaded" : null,
          request.physicalDocumentReceived ? "Physical received" : null,
          request.documentWaivedAt ? "Waived" : null,
        ]
          .filter(Boolean)
          .join(" · ") || "Satisfied"
      : request.documents.dueOn
        ? `Required — due ${formatDate(request.documents.dueOn)}`
        : "Required — missing";
  const calendarHref = `/people/leave/calendar?view=week&anchor=${request.startDate}`;
  const employeeHref = `/people/employees/${request.employeeId}`;
  const current = governed?.stages.find((s) => s.status === "CURRENT" || s.status === "HELD");
  const nextAction = governed?.act
    ? { title: `Waiting on you: ${governed.act.stageName}`, detail: "Read the request, then choose below." }
    : current
      ? {
          title: current.status === "HELD" ? `On hold: ${current.name}` : `With ${current.officers.map((o) => o.name).join(", ")}`,
          detail: current.status === "HELD" ? "Nobody eligible can sign this stage now. An officer has been alerted." : current.name,
        }
      : resolveNextAction({ request, pipeline, needsAction });
  const sentTo =
    current?.officers.map((o) => o.name).join(", ") ||
    (governed ? null : (pipeline.find((item) => item.status.toUpperCase() === "PENDING")?.title ?? null));
  const completedSteps = pipeline.filter((item) => {
    const status = item.status.toUpperCase();
    return (
      status === "APPROVED" ||
      status === "ACKNOWLEDGED" ||
      status === "COMPLETED" ||
      status === "REJECTED" ||
      status === "CANCELLED" ||
      status === "WITHDRAWN"
    );
  }).length;

  const overflowItems = [
    { key: "employee", label: "Open employee", href: employeeHref },
    { key: "leave-list", label: "All leave requests", href: "/people/leave" },
    { key: "calendar", label: "Who’s Out calendar", href: calendarHref },
  ];

  // Band: leave type, dates, status. Quick facts: request #, days, submitted,
  // the employee and the balance. Each fact once.
  const band = (
    <RecordBand
      title={request.leaveTypeName}
      subtitle={dateRange}
      icon={<CalendarDays />}
      chips={
        <RecordBandChip
          label={leaveStatusLabel(request.status, request.leaveTypeCategory)}
          tone={statusTone(request.status)}
        />
      }
      actions={
        <>
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={calendarHref} />}
          >
            <CalendarDays />
            Who’s Out
          </Button>
          {request.canDelete ? (
            <LeaveRequestDeleteAction
              leaveRequestId={request.id}
              requestLabel={
                request.requestNumber
                  ? `${request.requestNumber} · ${request.leaveTypeName}`
                  : `${request.employeeName} · ${request.leaveTypeName}`
              }
              leadingItems={overflowItems}
            />
          ) : (
            <OverflowMenu label="Leave request actions" items={overflowItems} />
          )}
        </>
      }
    />
  );

  const showBalance = Boolean(balanceContext?.scopedToContractYear);
  const rail = (
    <QuickFacts>
      <QuickFactsGroup title="Quick facts">
        {request.requestNumber ? (
          <QuickFact label="Request #" value={request.requestNumber} />
        ) : null}
        <QuickFact
          label="Working days"
          value={`${formatQuantity(request.requestedQuantity)} ${dayLabel}`}
        />
        <QuickFact
          label="Submitted"
          value={request.submittedAt ? formatDateTime(request.submittedAt) : "—"}
        />
        {request.submittedByName ? <QuickFact label="Submitted by" value={request.submittedByName} /> : null}
      </QuickFactsGroup>
      <QuickFactsGroup title="Employee">
        <QuickFactPerson
          name={request.employeeName}
          subtitle={[request.positionTitle, request.employeeNumber ? `#${request.employeeNumber}` : null]
            .filter(Boolean)
            .join(" · ")}
          initials={personInitialsFromDisplayName(request.employeeName)}
          href={employeeHref}
        />
      </QuickFactsGroup>
      {showBalance && balanceContext ? (
        <QuickFactsGroup title="Balance">
          {balanceContext.yearEntitlement != null ? (
            <QuickFact
              label="This year"
              value={`${balanceContext.yearEntitlement} ${balanceContext.unitLabel}`}
            />
          ) : null}
          {balanceContext.rolledOverFromPriorYears ? (
            <QuickFact
              label="Rolled over"
              value={`${balanceContext.rolledOverFromPriorYears} ${balanceContext.unitLabel}`}
            />
          ) : null}
          <QuickFact
            label="Remaining"
            value={`${balanceContext.availableBalance} ${balanceContext.unitLabel}`}
          />
          <p className="nx-qf-note">
            {balanceContext.yearPeriodLabel
              ? `Year ${balanceContext.yearIndex ?? "—"}: ${balanceContext.yearPeriodLabel}. `
              : null}
            {balanceContext.rolledOverFromPriorYears
              ? "Remaining includes days rolled over from earlier years of this contract."
              : request.leaveTypeCategory.toUpperCase() === "SICK"
                ? "Sick leave does not roll over between contract years."
                : null}
          </p>
        </QuickFactsGroup>
      ) : null}
    </QuickFacts>
  );

  return (
    <PageShell size={PEOPLE_SHELL_SIZE}>
      <RecordShell band={band} rail={rail}>
      {pendingChange}
      {justSent ? (
        <div role="status" className="rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-sm" data-testid="leave-sent">
          <p className="font-semibold text-heading">
            {sentTo ? `Sent to ${sentTo}` : "Leave request sent"}
          </p>
          <p className="mt-0.5 text-muted-foreground">
            {request.isOwner
              ? "You will get a notice when there is a decision. Nothing else to do for now."
              : `${request.employeeName} will get a notice when there is a decision.`}
          </p>
        </div>
      ) : null}
      <CalmCard
        icon={CircleCheck}
        title="What’s next"
        className={needsAction ? "border-primary/35" : undefined}
        id="leave-next"
      >
        <p className="text-sm font-semibold leading-snug text-heading">
          {nextAction.title}
        </p>
        <p className="mt-1 text-sm leading-snug text-muted-foreground">
          {nextAction.detail}
        </p>

        {request.status.toUpperCase() === "RETURNED" && request.finalDecisionComment ? (
          <p className="mt-3 text-sm" data-testid="leave-returned-reason">
            <span className="font-medium">What to correct: </span>
            {request.finalDecisionComment}
          </p>
        ) : null}
        {request.status.toUpperCase() === "REJECTED" ? (
          <div className="mt-3 space-y-3 text-sm" data-testid="leave-refused">
            <p>
              <span className="font-medium">Reason given: </span>
              {request.finalDecisionComment ?? "No reason was written."}
            </p>
            {request.isOwner ? (
              <>
                <p className="text-muted-foreground">
                  Any days held for this request are back in your balance. Talk to{" "}
                  {request.finalDecisionByName ?? "your manager"} if anything is unclear, or ask for other dates.
                </p>
                <Button nativeButton={false} variant="outline" render={<Link href="/me/leave/new" />}>
                  <CalendarDays />
                  Ask for other dates
                </Button>
              </>
            ) : null}
          </div>
        ) : null}

        {approverContext ? (
          <LeaveApproverDecisionPanel
            embedded
            request={request}
            overlap={approverContext.overlap}
            mayOpenLeave={approverContext.mayOpenLeave}
            balance={approverContext.balance}
            staffingChange={approverContext.staffingChange}
          />
        ) : null}

        {governedContext && (governedContext.warnings.length > 0 || governedContext.cover) ? (
          <div className="mt-3 space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="governed-warnings">
            {governedContext.warnings.map((w) => <p key={w}>{w}</p>)}
            {governedContext.cover ? (
              <p>
                {governedContext.cover.text}{" "}
                {governedContext.cover.canArrange ? <Link className="text-primary underline-offset-4 hover:underline" href={`/governance/authority?cover=${governedContext.cover.id}`}>Arrange signing cover</Link> : null}
              </p>
            ) : null}
          </div>
        ) : null}
        {governed?.act ? (
          <div className="mt-4 border-t border-border pt-4"><DecisionForm act={governed.act} /></div>
        ) : null}
        {request.canAcknowledge || request.canDecide ? (
          <div className="mt-4 space-y-4 border-t border-border pt-4">
            {request.canAcknowledge ? (
              <LeaveAcknowledgeForm
                leaveRequestId={request.id}
                requiresOverride={request.acknowledgeRequiresOverride}
              />
            ) : null}
            {request.canDecide ? (
              <LeaveDecisionForm
                leaveRequestId={request.id}
                mode={request.decisionMode}
                requiresOverride={request.decisionRequiresOverride}
              />
            ) : null}
            {request.canReturn ? (
              <LeaveReturnAction
                leaveRequestId={request.id}
                requiresOverride={request.returnRequiresOverride}
              />
            ) : null}
          </div>
        ) : null}
        {request.canConfirmReturn && !duty?.replaces ? (
          <ConfirmReturnToDutyForm leaveRequestId={request.id} />
        ) : null}
        {request.canResubmit ? (
          <div className="mt-4 border-t border-border pt-4">
            <Button
              nativeButton={false}
              render={<Link href={`/me/leave/new?correct=${request.id}`} />}
            >
              <PencilLine />
              Correct and resubmit
            </Button>
          </div>
        ) : null}
      </CalmCard>

      {governed && request.isOwner ? (
        <RequestProgress
          submittedAt={request.submittedAt ?? governed.startedAt}
          progress={progressOf(governed, {
            outstanding: request.documentRequired && !request.documentSatisfied && !request.documentWaivedAt
              ? [`Send your supporting document${request.documents.dueOn ? ` by ${formatDate(request.documents.dueOn)}` : ""}`]
              : [],
          })}
        />
      ) : null}

      <CalmCard icon={ClipboardList} title="Request">
        <DetailList>
          <DetailItem
            label="Leave type"
            value={`${request.leaveTypeCode} · ${label(request.leaveTypeCategory)}`}
          />
          {request.contractNumber ? (
            <DetailItem label="Contract" value={request.contractNumber} />
          ) : null}
          <DetailItem
            label="Covering"
            span="full"
            value={
              <LeaveCoverField
                leaveRequestId={request.id}
                coverEmployeeId={request.coverEmployeeId}
                coverName={request.coverName}
                options={request.canChangeCover ? coverOptions : null}
              />
            }
          />
          {showDocumentation ? (
            <DetailItem
              label="Supporting documents"
              value={
                request.documentRequired
                  ? request.documentWaivedAt && !request.hasDigitalAttachment && !request.physicalDocumentReceived
                    ? "Waived"
                    : request.documentSatisfied
                      ? "On file"
                      : request.documents.dueOn
                        ? `Required — due ${formatDate(request.documents.dueOn)}`
                        : "Required — missing"
                  : "On file"
              }
            />
          ) : null}
          {request.event ? (
            <DetailItem
              label="For (private)"
              span="full"
              value={
                <span data-testid="leave-event-detail">
                  {leaveEventLine(request.event)}
                  {request.event.documentName ? <span className="block text-muted-foreground">Document: {request.event.documentName}</span> : null}
                  {request.event.statement ? <span className="block font-normal text-muted-foreground" data-testid="leave-event-confirmed">Confirmed: {request.event.statement}</span> : null}
                  {request.event.note ? <span className="block whitespace-pre-wrap font-normal">{request.event.note}</span> : null}
                </span>
              }
            />
          ) : request.eventHidden ? (
            <DetailItem label="For" span="full" value={<span data-testid="leave-event-hidden">Private. HR has the details and the documents.</span>} />
          ) : null}
          {request.shortNoticeReason ? (
            <DetailItem
              label={`Short notice (${request.shortNoticeDaysGiven ?? 0} day${request.shortNoticeDaysGiven === 1 ? "" : "s"} given)`}
              value={request.shortNoticeReason}
              span="full"
            />
          ) : null}
          {request.reason ? (
            <DetailItem label="Reason" value={request.reason} span="full" />
          ) : null}
          {request.employeeComment ? (
            <DetailItem
              label="Comment for approver"
              value={request.employeeComment}
              span="full"
            />
          ) : null}
          {request.returnToDutyRequired && !duty?.replaces ? (
            <DetailItem
              label="Return to duty"
              value={
                request.returnConfirmedAt
                  ? `Confirmed${request.returnConfirmedByName ? ` by ${request.returnConfirmedByName}` : ""}`
                  : "Confirmation still required"
              }
            />
          ) : null}
        </DetailList>
      </CalmCard>

      {governed ? (
        <GovernedRequestSection
          alsoTold="HR"
          workflow={governed}
          people={governedContext?.people ?? []}
          intro={correctionLinks ? <LeaveCorrectionLinksText links={correctionLinks} /> : null}
        />
      ) : timeline ? (
        <LeaveWorkflowTimelineSection
          timeline={timeline}
          finalDecision={
            request.finalDecisionByName
              ? `Final decision by ${request.finalDecisionByName}${
                  request.finalDecisionComment ? ` — ${request.finalDecisionComment}` : ""
                }`
              : null
          }
        />
      ) : (
      <CalmCard
        icon={GitBranch}
        title="Workflow"
        meta={
          pipeline.length > 0 ? `${completedSteps}/${pipeline.length} complete` : undefined
        }
      >

        {pipeline.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No acknowledgement or approval steps on this request.
          </p>
        ) : (
          <ol className="space-y-0">
            {pipeline.map((item, index) => (
              <li
                key={item.key}
                className="relative flex gap-3 pb-3.5 last:pb-0"
              >
                <div className="flex flex-col items-center">
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold tabular-nums",
                      pipelineStepTone(item.status),
                    )}
                  >
                    {index + 1}
                  </span>
                  {index < pipeline.length - 1 ? (
                    <span
                      className="mt-1 w-px flex-1 bg-border/70"
                      aria-hidden
                    />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <div className="min-w-0">
                      <p className="text-sm font-medium leading-snug">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {[item.meta, item.at ? formatDateTime(item.at) : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {item.comment ? (
                        <p className="mt-1.5 text-sm whitespace-pre-wrap text-muted-foreground">
                          {item.comment}
                        </p>
                      ) : null}
                    </div>
                    <Badge
                      variant={leaveStatusBadgeVariant(item.status)}
                      className="shrink-0"
                    >
                      {label(item.status)}
                    </Badge>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}

        {request.finalDecisionByName ? (
          <p className="text-xs text-muted-foreground">
            Final decision by {request.finalDecisionByName}
            {request.finalDecisionComment
              ? ` — ${request.finalDecisionComment}`
              : ""}
          </p>
        ) : null}
      </CalmCard>
      )}

      {request.sick ? <SickLeaveRequestCard sick={request.sick} caseHref={caseHref} /> : null}
      {workInjury}

      {showDocumentation ? (
        <DisclosureSection
          id="leave-docs-heading"
          title="Supporting documents"
          summary={documentationSummary ?? undefined}
        >
          <div className="space-y-4">
            <DetailList columns={2}>
              <DetailItem
                label="Needed"
                value={
                  request.documentRequired
                    ? request.documents.documentKinds.join(", ") || "Supporting document"
                    : "Not required for this request"
                }
                hint={
                  request.documentRequired
                    ? request.documents.reasons.join(" ") ||
                      `${formatQuantity(request.requestedQuantity)} calculated day${dayLabel === "day" ? "" : "s"} (includes sandwich weekends when applicable)`
                    : undefined
                }
              />
              <DetailItem
                label="Status"
                value={
                  request.documentWaivedAt && !request.hasDigitalAttachment && !request.physicalDocumentReceived
                    ? "Waived"
                    : request.documentSatisfied
                      ? "Satisfied"
                      : request.documentRequired
                        ? request.documents.dueOn
                          ? `Outstanding — due ${formatDate(request.documents.dueOn)}`
                          : "Outstanding"
                        : "—"
                }
                hint={
                  [
                    request.hasDigitalAttachment
                      ? `${request.attachments.length} upload${request.attachments.length === 1 ? "" : "s"}`
                      : null,
                    request.physicalDocumentReceived
                      ? "Physical received"
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || undefined
                }
              />
            </DetailList>

            {request.documents.outstanding && request.documents.mode !== "BEFORE_SUBMIT" ? (
              <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground" data-testid="leave-document-mode">
                {request.documents.holdsFinal
                  ? "The final decision waits for this document."
                  : LEAVE_MISSING_DOCUMENT_LABELS[request.documents.mode]}
              </p>
            ) : null}

            {request.documentWaivedAt ? (
              <div className="rounded-lg border border-border px-3 py-2.5" data-testid="leave-document-waived">
                <p className="text-xs text-muted-foreground">Document waived</p>
                <p className="mt-1 text-sm font-medium">
                  {formatDateTime(request.documentWaivedAt)}
                  {request.documentWaivedByName ? ` · ${request.documentWaivedByName}` : ""}
                </p>
                {request.documentWaiverReason ? <p className="mt-2 text-sm whitespace-pre-wrap">{request.documentWaiverReason}</p> : null}
              </div>
            ) : null}

            {request.physicalDocumentReceived ? (
              <div className="rounded-lg border border-border px-3 py-2.5">
                <p className="text-xs text-muted-foreground">
                  Physical document
                </p>
                <p className="mt-1 text-sm font-medium">
                  Received
                  {request.physicalDocumentReceivedAt
                    ? ` · ${formatDateTime(request.physicalDocumentReceivedAt)}`
                    : ""}
                </p>
                {request.physicalDocumentReceivedByName ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Recorded by {request.physicalDocumentReceivedByName}
                  </p>
                ) : null}
                {request.physicalDocumentNote ? (
                  <p className="mt-2 text-sm whitespace-pre-wrap">
                    {request.physicalDocumentNote}
                  </p>
                ) : null}
              </div>
            ) : null}

            {request.attachments.length > 0 ? (
              <ListFrame>
                {request.attachments.map((attachment) => {
                  const sizeLabel = formatFileSize(attachment.fileSize);

                  return (
                    <div
                      key={attachment.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {attachment.fileName}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {[
                            attachment.mimeType,
                            sizeLabel || null,
                            formatDateTime(attachment.uploadedAt),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          nativeButton={false}
                          variant="outline"
                          size="sm"
                          render={
                            <a
                              href={attachment.viewUrl}
                              target="_blank"
                              rel="noreferrer"
                            />
                          }
                        >
                          <FileText />
                          View
                        </Button>
                        <Button
                          nativeButton={false}
                          variant="outline"
                          size="sm"
                          render={
                            <a href={attachment.downloadUrl} download />
                          }
                        >
                          <Download />
                          Download
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </ListFrame>
            ) : null}

            {request.canAddDocument ? <AddLeaveDocumentForm leaveRequestId={request.id} /> : null}

            {request.canRecordPhysicalDocument &&
            !request.physicalDocumentReceived ? (
              <LeavePhysicalDocumentForm leaveRequestId={request.id} />
            ) : null}

            {request.canWaiveDocument ? <WaiveLeaveDocumentForm leaveRequestId={request.id} /> : null}
          </div>
        </DisclosureSection>
      ) : null}

      {duty?.card}
      {changes}

      {showLifecycle ? (
        <DisclosureSection
          id="leave-lifecycle-heading"
          title={
            request.canWithdraw ? "Withdraw request" : "Cancel approved leave"
          }
          summary="Secondary action"
        >
          <LeaveLifecycleActions
            leaveRequestId={request.id}
            canWithdraw={request.canWithdraw}
            canCancel={request.canCancel}
            cancelByHr={request.cancelByHr}
            hideHeading
          />
        </DisclosureSection>
      ) : null}
      </RecordShell>
    </PageShell>
  );
}
