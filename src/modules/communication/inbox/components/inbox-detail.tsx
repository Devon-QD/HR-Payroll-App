import Link from "next/link";
import { ArrowUpRight, ShieldCheck } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { AbsenceNoticeView } from "@/src/modules/governance/components/absence-notice-view";
import { getNotice } from "@/src/modules/governance/data/absence-notices";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { AnnouncementBody } from "@/src/modules/communication/announcements/components/announcement-body";
import { AcknowledgeAnnouncementButton } from "@/src/modules/communication/announcements/components/acknowledge-button";
import { listAnnouncementsForReader } from "@/src/modules/communication/announcements/data/get-announcements";
import { InboxDoneToggle } from "@/src/modules/communication/inbox/components/inbox-client";
import { INBOX_TYPE_ICON } from "@/src/modules/communication/inbox/components/inbox-list";
import type { InboxItem } from "@/src/modules/communication/inbox/lib/inbox-types";
import { OwnTaskActions } from "@/src/modules/hr/components/own-task-actions";
import { lifecycleTaskText } from "@/src/modules/hr/lib/lifecycle-task-text";
import { getMyLifecycleTasks } from "@/src/modules/hr/data/get-my-lifecycle-tasks";
import { LeaveAcknowledgeForm } from "@/src/modules/hr/components/leave-acknowledge-form";
import { LeaveDecisionForm } from "@/src/modules/hr/components/leave-decision-form";
import { getLeaveApproverBalanceContext, getLeaveOverlapHints } from "@/src/modules/hr/data/get-leave-calendar";
import { getLeaveRequestDetail } from "@/src/modules/hr/data/get-leave-requests";
import { LeaveReturnAction } from "@/src/modules/workflow/components/leave-return-action";
import { LeaveWorkflowTimelineSection } from "@/src/modules/workflow/components/leave-workflow-timeline";
import { getLeaveWorkflowTimeline } from "@/src/modules/workflow/data/get-leave-workflow-timeline";
import { DeskInboxDetail } from "@/src/modules/communication/helpdesk/components/desk-inbox-detail";

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function Fact({ label, children, testId }: { label: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-xs" data-testid={testId}>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="mt-1.5 text-sm text-foreground">{children}</div>
    </div>
  );
}

function DetailHeader({
  item,
  heading,
  sub,
  avatar,
  actions,
}: {
  item: InboxItem;
  heading: string;
  sub: React.ReactNode;
  avatar?: string;
  actions?: React.ReactNode;
}) {
  const Icon = INBOX_TYPE_ICON[item.type];
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {avatar ? (
          <Avatar className="size-12 shrink-0" aria-hidden>
            <AvatarFallback className="bg-tint text-base font-semibold text-primary">{avatar}</AvatarFallback>
          </Avatar>
        ) : (
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-tint text-primary" aria-hidden>
            <Icon className="size-5" />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="font-heading text-xl font-semibold tracking-tight text-foreground" data-testid="inbox-detail-title">
            {heading}
          </h2>
          <div className="mt-0.5 text-sm text-muted-foreground">{sub}</div>
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

async function LeaveDetail({ item }: { item: InboxItem }) {
  const request = await getLeaveRequestDetail(item.ref.leaveRequestId!);
  if (!request) {
    return <p className="text-sm text-muted-foreground">This leave request is no longer available to you.</p>;
  }
  const capabilities = await getUserCapabilities();
  const awaiting = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"].includes(request.status);
  const [timeline, balance, overlaps] = await Promise.all([
    getLeaveWorkflowTimeline({ leaveRequestId: request.id, canManageLeave: capabilities?.can("leave.manage") ?? false }),
    // Participants (owner, approvers, HR) may see this balance on the leave page too.
    getLeaveApproverBalanceContext({
      leaveBalanceId: request.leaveBalanceId,
      employeeId: request.employeeId,
      contractId: request.contractId,
      leaveTypeCategory: request.leaveTypeCategory,
      leaveTypeName: request.leaveTypeName,
      leaveTypeCode: request.leaveTypeCode,
      startDate: request.startDate,
      requestedQuantity: request.balanceQuantity,
    }),
    awaiting && !request.isOwner
      ? requireSessionOrganizationId().then((organizationId) =>
          getLeaveOverlapHints({
            employeeId: request.employeeId,
            startDate: request.startDate,
            endDate: request.endDate,
            organizationId,
            excludeRequestId: request.id,
            forViewer: true,
          }),
        )
      : Promise.resolve([]),
  ]);

  const total = timeline?.steps.length ?? 0;
  const current = timeline?.steps.find((s) => s.status === "PENDING");
  const days = Number(request.requestedQuantity);
  const canAct = request.canDecide || request.canAcknowledge;
  // The inbox only offers what the viewer may do without an override; an
  // override (someone else's step) stays on the leave page with its reason.
  const plainDecide = request.canDecide && !request.decisionRequiresOverride;
  const plainAck = request.canAcknowledge && !request.acknowledgeRequiresOverride;
  const plainReturn = request.canReturn && !request.returnRequiresOverride;

  return (
    <div className="space-y-5">
      <DetailHeader
        item={item}
        avatar={initials(request.employeeName)}
        heading={`${request.leaveTypeName} · ${request.employeeName}`}
        sub={
          <>
            {formatDisplayDate(request.startDate)} – {formatDisplayDate(request.endDate)} · {days} day{days === 1 ? "" : "s"}
            {current && total > 0 ? ` · Step ${current.sequence} of ${total}` : ""}
            {request.requestNumber ? ` · ${request.requestNumber}` : ""}
          </>
        }
        actions={
          <Button nativeButton={false} variant="outline" render={<Link href={`/people/leave/${request.id}`} />}>
            Open request
            <ArrowUpRight />
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Fact label="Balance" testId="inbox-leave-balance">
          {balance ? (
            <span className="font-heading text-lg font-semibold tabular-nums">
              {balance.availableAfterReject} → {balance.availableAfterApprove} {balance.unitLabel}
            </span>
          ) : (
            <span className="text-muted-foreground">Not tracked for this leave</span>
          )}
        </Fact>
        <Fact label="Team that week">
          {overlaps.length === 0
            ? "Nobody else away"
            : `${overlaps.length} other ${overlaps.length === 1 ? "person" : "people"} away (${overlaps
                .slice(0, 2)
                .map((o) => o.employeeName)
                .join(", ")}${overlaps.length > 2 ? "…" : ""})`}
        </Fact>
        <Fact label="Route">
          {timeline && timeline.steps.length > 0
            ? timeline.steps
                .map((s) => s.assigneeName ?? s.poolLabel ?? s.label)
                .join(" → ")
            : "—"}
        </Fact>
      </div>

      {request.shortNoticeReason ? (
        <Fact label={`Short notice: ${request.shortNoticeDaysGiven ?? 0} day${request.shortNoticeDaysGiven === 1 ? "" : "s"} given`}>
          {request.shortNoticeReason}
        </Fact>
      ) : null}

      {request.reason || request.employeeComment ? (
        <Fact label="Employee’s note">{request.employeeComment ?? request.reason}</Fact>
      ) : null}

      {canAct && (plainDecide || plainAck) ? (
        <section
          className="space-y-4 rounded-xl border border-primary/35 bg-primary/[0.04] p-4"
          aria-label="Your decision"
          data-testid="inbox-leave-actions"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
            {plainAck && !plainDecide ? "Acknowledge" : "Your decision"}
          </p>
          {plainAck ? <LeaveAcknowledgeForm leaveRequestId={request.id} /> : null}
          {plainDecide ? <LeaveDecisionForm leaveRequestId={request.id} mode={request.decisionMode} /> : null}
          {plainReturn ? <LeaveReturnAction leaveRequestId={request.id} /> : null}
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5" aria-hidden />
            Nobody can decide their own leave. Decisions are recorded once, on the leave request.
          </p>
        </section>
      ) : canAct ? (
        <p className="text-sm text-muted-foreground">
          This step is assigned to someone else. Deciding it is an override with a written reason —{" "}
          <Link className="text-primary underline-offset-4 hover:underline" href={`/people/leave/${request.id}`}>
            open the request
          </Link>
          .
        </p>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="inbox-leave-status">
          Status: <Badge variant="secondary">{request.status.replaceAll("_", " ").toLowerCase()}</Badge>
        </p>
      )}

      {timeline ? (
        <LeaveWorkflowTimelineSection
          timeline={timeline}
          finalDecision={
            request.finalDecisionByName
              ? `Final decision by ${request.finalDecisionByName}${request.finalDecisionComment ? ` — ${request.finalDecisionComment}` : ""}`
              : null
          }
        />
      ) : null}
    </div>
  );
}

function PayrollDetail({ item }: { item: InboxItem }) {
  const isBatch = item.type === "ach";
  return (
    <div className="space-y-5">
      <DetailHeader
        item={item}
        heading={item.title}
        sub={item.subtitle}
        actions={
          <Button nativeButton={false} render={<Link href={item.href} />}>
            {isBatch ? "Open payment batch" : "Open pay run"}
            <ArrowUpRight />
          </Button>
        }
      />
      <Fact label="Two-person check">
        {item.tab === "waiting"
          ? "You prepared this, so someone else must approve it."
          : item.tab === "done"
            ? "Approved by you."
            : "Review and approve on the payroll page. The preparer cannot approve their own work, and approval asks for a fresh two-step verification."}
      </Fact>
      <p className="text-sm text-muted-foreground">
        Payroll approvals stay on the payroll pages, unchanged. The inbox only shows what is waiting and links to it.
      </p>
    </div>
  );
}

/** Expense claims to approve and things to sign: the work happens on its own page. */
function OpenDetail({ item }: { item: InboxItem }) {
  return (
    <div className="space-y-5">
      <DetailHeader
        item={item}
        heading={item.title}
        sub={item.subtitle}
        actions={
          <Button nativeButton={false} render={<Link href={item.href} />}>
            {item.type === "expense"
              ? "Open the claim"
              : item.type === "appraisal"
                ? "Open the appraisal"
                : item.type === "requisition"
                  ? "Open the requisition"
                  : item.type === "salary"
                    ? "Open their payroll page"
                    : item.type === "jobchange"
                      ? "Open the job change"
                      : item.type === "workflow"
                      ? "Open the workflow"
                      : item.type === "structure"
                      ? "Open the change"
                      : item.type === "probation"
                        ? "Open the review"
                        : item.type === "duty"
                          ? "Open the form"
                          : item.type === "finalpay"
                            ? "Open final pay"
                    : "Read and sign"}
            <ArrowUpRight />
          </Button>
        }
      />
      <Fact label="What to do">
        {item.type === "finalpay"
          ? item.tab === "waiting"
            ? "You sent this, so another payroll person has to approve it."
            : item.badge?.label === "Approve"
              ? "Check the amounts and the choices, then approve it or send it back with a reason."
              : "Make the choices, then send it for approval. It leaves your list once it is sent."
          : item.type === "duty"
          ? item.tab === "waiting"
            ? "You have signed. It leaves this list once it is confirmed."
            : "Open the form and do your step. It leaves your list once that is saved."
          : item.type === "jobchange"
          ? item.tab === "waiting"
            ? "You proposed this, so someone else has to approve it."
            : "See what the change would do, then approve or decline it. If it could not take effect, the page says why."
          : item.type === "workflow"
          ? item.tab === "waiting"
            ? "You prepared this version, so someone else has to check it."
            : "See the stages and who it changes, then approve or decline it. Nothing changes until it is approved."
          : item.type === "structure"
          ? item.tab === "waiting"
            ? "You prepared this, or it moves your own position, so someone else has to approve it."
            : "See who would answer to whom and whose approval routes change, then approve or decline it. If it could not take effect, it says why."
          : item.type === "probation"
          ? "Say how they are doing against the objectives. It leaves your list once the review is saved."
          : item.type === "salary"
          ? "Enter the salary, or settle the months owed. It leaves the list once that is done."
          : item.type === "expense"
          ? "Approve it, return it for changes, or reject it with a reason. It leaves your list once decided."
          : item.type === "appraisal"
            ? "Open the appraisal and do your step. It leaves your list once you have done it."
          : item.type === "requisition"
            ? "Check the lines, then approve, return it for changes, or reject it with a reason. It leaves your list once decided."
          : "Read the document and sign it with your typed name. It leaves your list once signed."}
      </Fact>
    </div>
  );
}

function ReminderDetail({ item }: { item: InboxItem }) {
  return (
    <div className="space-y-5">
      <DetailHeader
        item={item}
        heading={item.title}
        sub={item.subtitle}
        actions={
          <>
            <Button nativeButton={false} variant="outline" render={<Link href={item.href} />}>
              {item.type === "document" ? "Add new copy" : item.type === "probation" ? "Record decision" : "Open contract"}
              <ArrowUpRight />
            </Button>
            <InboxDoneToggle itemKey={item.key} done={item.tab === "done"} />
          </>
        }
      />
      <Fact label={item.type === "probation" || item.type === "document" ? "What to do" : "Decision"}>
        {item.type === "document"
          ? "Add the new one when you have it: its expiry date and a copy. That clears the reminder for everyone; marking this done only clears it from your inbox."
          : item.type === "probation"
          ? "Record whether the appointment is confirmed, the probation extended, or the person is not continuing. That clears the reminder for everyone; marking this done only clears it from your inbox."
          : "Renew, amend or close the contract. Contracts never end employment automatically. Marking this done only clears it from your inbox."}
      </Fact>
    </div>
  );
}

async function AnnouncementDetail({ item }: { item: InboxItem }) {
  const user = await requireCurrentUser();
  const list = await listAnnouncementsForReader(user.id, user.organizationId);
  const a = list.find((x) => x.id === item.ref.announcementId);
  if (!a) return <p className="text-sm text-muted-foreground">This announcement is no longer available.</p>;
  return (
    <div className="space-y-5">
      <DetailHeader
        item={item}
        heading={a.title}
        sub={
          <>
            {a.authorName ? `From ${a.authorName} · ` : ""}
            {formatDisplayDateTime(a.publishedAt)}
            {a.acknowledgeBy ? ` · acknowledge by ${formatDisplayDate(a.acknowledgeBy)}` : ""}
          </>
        }
        actions={
          <Button nativeButton={false} variant="outline" render={<Link href={`/announcements/${a.id}`} />}>
            Open
            <ArrowUpRight />
          </Button>
        }
      />
      <AnnouncementBody html={a.bodyHtml} className="rounded-xl border border-border bg-card p-5" />
      <AcknowledgeAnnouncementButton announcementId={a.id} acknowledged={a.acknowledged} />
    </div>
  );
}

/** One onboarding or exit task: what to do, and the buttons to say how it went. */
async function LifecycleInboxDetail({ item }: { item: InboxItem }) {
  const task = (await getMyLifecycleTasks()).find((t) => t.id === item.ref.taskId);
  if (!task) return <p className="text-sm text-muted-foreground">This task is no longer with you.</p>;
  const joining = task.kind === "onboarding";
  return (
    <div className="space-y-5">
      <DetailHeader
        item={item}
        heading={task.label}
        sub={[
          task.employeeName ?? "For you",
          task.date ? `${joining ? "starts" : "last day"} ${formatDisplayDate(task.date)}` : null,
          task.dueAt && task.state !== "DONE" ? `due ${formatDisplayDate(task.dueAt.slice(0, 10))}` : null,
        ].filter(Boolean).join(" · ")}
        actions={
          task.link ? (
            <Button nativeButton={false} variant={task.canFinish ? "outline" : "default"} render={<Link href={task.link.href} />}>
              {task.link.label}
              <ArrowUpRight />
            </Button>
          ) : undefined
        }
      />
      <Fact label="What to do">
        {task.instructions ? <p className="mb-2 whitespace-pre-line">{task.instructions}</p> : null}
        <p>{lifecycleTaskText(task)}</p>
        {task.note ? <p className="mt-2 text-muted-foreground">Reason: {task.note}</p> : null}
      </Fact>
      <OwnTaskActions kind={task.kind} taskId={task.id} canFinish={task.canFinish} canReport={task.canReport} canCheck={task.state === "CHECK"} />
    </div>
  );
}


async function NoticeDetail({ item }: { item: InboxItem }) {
  const capabilities = await getUserCapabilities();
  const notice = capabilities ? await getNotice(capabilities, await requireSessionOrganizationId(), item.ref.noticeId!) : null;
  if (!notice) {
    return <p className="text-sm text-muted-foreground">This absence notice is no longer available to you.</p>;
  }
  return <AbsenceNoticeView notice={notice} />;
}

export async function InboxDetail({ item }: { item: InboxItem }) {
  return (
    <div className="space-y-5" data-testid="inbox-detail" data-item-key={item.key}>
      {item.ref.noticeId ? (
        <NoticeDetail item={item} />
      ) : item.type === "leave" ? (
        <LeaveDetail item={item} />
      ) : item.type === "payrun" || item.type === "ach" ? (
        <PayrollDetail item={item} />
      ) : item.type === "announcement" ? (
        <AnnouncementDetail item={item} />
      ) : item.type === "lifecycle" ? (
        <LifecycleInboxDetail item={item} />
      ) : item.type === "desk" ? (
        <DeskInboxDetail ticketId={item.ref.ticketId!} />
      ) : item.type === "expense" || item.type === "signature" || item.type === "appraisal" || item.type === "requisition" || item.type === "salary" || item.type === "jobchange" || item.type === "structure" || item.type === "workflow" || item.type === "duty" || item.type === "finalpay" || item.key.startsWith("probation-review:") ? (
        <OpenDetail item={item} />
      ) : (
        <ReminderDetail item={item} />
      )}
    </div>
  );
}
