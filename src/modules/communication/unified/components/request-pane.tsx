import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, FileSignature, Lock, Scale } from "lucide-react";

import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { cn } from "@/lib/utils";
import { formatDisplayDateTime } from "@/src/lib/format";
import {
  DeleteRequestButton,
  DeskComposer,
  DeskTicketControls,
  RequesterActions,
  ResolveTicketButton,
  TicketMarkRead,
  WithdrawRequestButton,
} from "@/src/modules/communication/helpdesk/components/ticket-client";
import { ConfidentialBadge, PriorityBadge, TargetMeter, TicketStatusBadge } from "@/src/modules/communication/helpdesk/components/ticket-parts";
import type { DeskViewer, ThreadEntry, TicketDetail } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { DESK_BY_CODE } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { OpenCaseFromRequest } from "@/src/modules/cases/components/open-case-from-request";
import { whenLabel } from "@/src/modules/communication/inbox/components/inbox-list";
import {
  ArchiveItemButton,
  DeleteForMeButton,
  DetailsPanel,
  DetailsProvider,
  DetailsToggle,
  RequestLive,
  ThreadScroller,
} from "@/src/modules/communication/unified/components/request-client";
import { DESK_MARK } from "@/src/modules/communication/unified/components/desk-mark";

function firstName(name: string) {
  return name.split(" ")[0] ?? name;
}

function days(n: number) {
  return `${n} working day${n === 1 ? "" : "s"}`;
}

/** Templates for "Generate letter" — only for HR staff who can manage people, on letter categories. */
async function letterTemplates(t: TicketDetail, viewer: DeskViewer) {
  if (!t.access.handle || !t.suggestsLetter || !t.requesterEmployeeId || !viewer.permissions.includes("people.manage")) return null;
  return prisma.correspondenceTemplate.findMany({
    where: { organizationId: viewer.organizationId, isActive: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: 50,
  });
}

/**
 * A help request in the Messages pane: header with number, desk, category,
 * status and the response-time bar; the thread as a chat (system lines for
 * opened / assigned / resolved / withdrawn / reopened); the composer. Desk
 * staff also get Reply / Internal note, Generate letter and Resolve, and the
 * details panel. Everything here comes from `getTicketDetail`, which already
 * removed internal notes and desk-only events for the requester.
 */
export async function RequestPane({ t, viewer }: { t: TicketDetail; viewer: DeskViewer }) {
  const desk = DESK_BY_CODE[t.desk];
  const asDesk = t.access.handle;
  const active = t.status !== "RESOLVED" && t.status !== "CLOSED";
  const templates = await letterTemplates(t, viewer);
  const requester = firstName(t.requesterName);
  const handling = asDesk
    ? t.assigneeUserId === viewer.userId
      ? "assigned to you"
      : t.assigneeName
        ? `assigned to ${t.assigneeName}`
        : "unassigned"
    : t.assigneeName
      ? `${t.assigneeName} is handling it`
      : `with the ${desk.label}`;
  const firstReply = t.firstReply.repliedAt
    ? `first reply in ${t.firstReply.took}`
    : t.firstReply.progress
      ? `first reply: ${t.firstReply.progress.label}`
      : null;

  const details = asDesk ? (
    <div className="divide-y divide-border text-sm">
      <section className="space-y-2 p-4" aria-labelledby={`req-facts-${t.id}`}>
        <h3 id={`req-facts-${t.id}`} className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Request
        </h3>
        <dl className="space-y-1.5">
          <Fact label="Number">
            <span className="font-semibold">{t.number}</span>
          </Fact>
          <Fact label="Requester">{t.requesterName}</Fact>
          <Fact label="Category">{t.categoryLabel}</Fact>
          <Fact label="Visibility">
            {t.confidential ? (
              <span className="inline-flex items-center gap-1">
                <Lock className="size-3.5 text-destructive" aria-hidden />
                You and {requester} only
              </span>
            ) : (
              desk.label
            )}
          </Fact>
          <Fact label="Opened">{formatDisplayDateTime(t.createdAt)}</Fact>
        </dl>
      </section>
      <section className="space-y-2 p-4" data-testid="ticket-response-time">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Response time</h3>
        {t.progress ? (
          <>
            <TargetMeter progress={t.progress} label="Resolution target" />
            <p className="text-xs text-muted-foreground">
              Resolution target {days(t.resolution.targetDays)}
              {firstReply ? ` · ${firstReply}` : ""}
            </p>
          </>
        ) : (
          <p className="text-foreground">
            {t.status === "CLOSED" ? "Closed" : "Resolved"}
            {t.resolvedAt ? ` ${formatDisplayDateTime(t.resolvedAt)}` : ""}
            {t.resolvedAt ? (
              <span className="text-muted-foreground">
                {" "}
                · {new Date(t.resolvedAt) <= new Date(t.resolution.due) ? "within" : "after"} the {days(t.resolution.targetDays)} target
              </span>
            ) : null}
          </p>
        )}
      </section>
      {t.canOpenCase ? (
        <section className="space-y-2 p-4">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Formal process</h3>
          <OpenCaseFromRequest ticketId={t.id} />
        </section>
      ) : null}
      <section className="space-y-2 p-4">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Handling</h3>
        <DeskTicketControls
          ticketId={t.id}
          assigneeUserId={t.assigneeUserId}
          priority={t.priority}
          options={t.assigneeOptions.map((o) => ({ id: o.id, name: o.name }))}
          confidential={t.confidential}
          closed={t.status === "CLOSED"}
          canDelete={t.canDeskDelete}
        />
      </section>
      {templates ? (
        <section className="space-y-2 p-4">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Suggested action</h3>
          <form method="GET" action={`/people/employees/${t.requesterEmployeeId}/documents/new`} className="space-y-2" data-testid="ticket-generate-letter">
            <p className="text-xs text-muted-foreground">Pre-filled from {requester}’s record; saved to their file. Reply here when it is ready.</p>
            {templates.length > 0 ? (
              <>
                <label htmlFor={`template-${t.id}`} className="sr-only">
                  Letter template
                </label>
                <select
                  id={`template-${t.id}`}
                  name="templateId"
                  className="h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground"
                >
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            <Button type="submit" className="w-full">
              <FileSignature />
              Generate letter
            </Button>
          </form>
        </section>
      ) : null}
      {active ? (
        <section className="space-y-2 p-4">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Close</h3>
          <ResolveTicketButton ticketId={t.id} requesterFirstName={requester} autoCloseDays={t.autoCloseDays} />
          <p className="text-xs text-muted-foreground">
            {requester} is asked to confirm; it closes after {t.autoCloseDays} days without a reply.
          </p>
        </section>
      ) : null}
      {t.desk === "HR" ? (
        <p className="m-4 rounded-xl border border-warning/50 bg-warning-bg p-3 text-xs text-foreground">
          <Lock className="mr-1 inline size-3.5 text-warning-ink" aria-hidden />
          Confidential categories (grievances, health) go only to the confidential handler the employee chose, and never
          appear in shared queues, counts or reports.
        </p>
      ) : null}
    </div>
  ) : null;

  return (
    <DetailsProvider>
      <div className="flex min-h-0 flex-1 flex-col" data-testid="ticket-detail" data-ticket-id={t.id} data-role={asDesk ? "handler" : "requester"}>
        <RequestLive />
        <TicketMarkRead ticketId={t.id} unread={t.unread} />
        {t.formalCase ? (
          <Link
            href={`/cases/${t.formalCase.id}`}
            className="flex items-center gap-2 border-b border-border bg-tint px-4 py-2 text-sm font-medium text-primary hover:underline sm:px-6"
            data-testid="ticket-formal-case"
          >
            <Scale className="size-4" aria-hidden />
            This is now a formal grievance: {t.formalCase.caseNumber}. Open the case
          </Link>
        ) : null}
        <header className="flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-3 sm:px-6">
          <Link href="/messages" className="inline-flex items-center text-sm font-medium text-primary lg:hidden" aria-label="Back to messages">
            <ChevronLeft className="size-4" aria-hidden />
          </Link>
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-semibold",
              t.confidential ? "bg-destructive-bg text-destructive" : DESK_MARK[t.desk].className,
            )}
            aria-hidden
          >
            {t.confidential ? <Lock className="size-4" /> : DESK_MARK[t.desk].text}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold" data-testid="ticket-subject">
              {t.subject}
            </h2>
            <p className="truncate text-xs text-muted-foreground">
              {desk.label} · {t.categoryLabel} · {handling}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {t.confidential ? <ConfidentialBadge /> : null}
            <TicketStatusBadge status={t.status} requester={!asDesk} withdrawn={t.withdrawn} />
            {asDesk && t.priority !== "NORMAL" ? <PriorityBadge priority={t.priority} /> : null}
            {templates ? (
              <Button
                nativeButton={false}
                variant="outline"
                size="sm"
                render={<Link href={`/people/employees/${t.requesterEmployeeId}/documents/new`} />}
                data-testid="header-generate-letter"
              >
                <FileSignature />
                Generate letter
              </Button>
            ) : null}
            {asDesk && active ? (
              <ResolveTicketButton ticketId={t.id} requesterFirstName={requester} autoCloseDays={t.autoCloseDays} compact />
            ) : null}
            {!asDesk ? <ArchiveItemButton type="request" id={t.id} /> : null}
            {!asDesk && t.canDelete ? <DeleteRequestButton ticketId={t.id} number={t.number} size="sm" redirectTo="/messages" /> : null}
            {!asDesk && t.canWithdraw ? <WithdrawRequestButton ticketId={t.id} size="sm" /> : null}
            {asDesk || !t.canDelete ? (
              <DeleteForMeButton
                ticketId={t.id}
                number={t.number}
                asDesk={asDesk}
                willWithdraw={!asDesk && t.canWithdraw}
                otherName={requester}
              />
            ) : null}
            {asDesk ? <DetailsToggle /> : null}
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-card px-4 py-2 text-xs text-muted-foreground sm:px-6" data-testid="request-sla-strip">
          {t.progress ? (
            <>
              <span>Response time</span>
              <div className="w-36">
                <TargetMeter progress={t.progress} label="Resolution target" />
              </div>
            </>
          ) : (
            <span>{t.status === "CLOSED" ? (t.withdrawn ? "Withdrawn" : "Closed") : "Resolved"}</span>
          )}
          {firstReply ? <span>· {firstReply}</span> : null}
          <span>· Request number {t.number}</span>
          {!asDesk ? (
            <span>
              · Priority <PriorityBadge priority={t.priority} />
            </span>
          ) : null}
        </div>

        <div className="flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <ThreadScroller count={t.thread.length}>
              <RequestThread t={t} asDesk={asDesk} />
            </ThreadScroller>
            <div className="border-t border-border bg-card px-4 pt-3 pb-3 sm:px-6">
              {asDesk ? (
                t.status === "CLOSED" ? (
                  <p className="text-sm text-muted-foreground">This request is closed.</p>
                ) : (
                  <DeskComposer ticketId={t.id} requesterFirstName={requester} deskShort={desk.short} canReply={active} />
                )
              ) : (
                <RequesterActions
                  ticketId={t.id}
                  number={t.number}
                  status={t.status}
                  autoCloseDays={t.autoCloseDays}
                  canDelete={t.canDelete}
                  canWithdraw={t.canWithdraw}
                  withdrawn={t.withdrawn}
                  showRemoval={false}
                />
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                Updates live · Enter sends, Shift+Enter adds a line ·{" "}
                {t.confidential
                  ? asDesk
                    ? `Only you and ${requester} can read this request.`
                    : `Only you and ${t.assigneeName ?? "your handler"} can read this request.`
                  : asDesk
                    ? `${requester} sees replies, never internal notes.`
                    : `Only you and the ${desk.label} can read this request.`}
              </p>
            </div>
          </div>
          {details ? <DetailsPanel>{details}</DetailsPanel> : null}
        </div>
      </div>
    </DetailsProvider>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-foreground">{children}</dd>
    </div>
  );
}

/**
 * The request as a chat. "My side" is the requester's for the requester and
 * the desk's for desk staff. Internal notes only ever reach desk staff.
 */
function RequestThread({ t, asDesk }: { t: TicketDetail; asDesk: boolean }) {
  const desk = DESK_BY_CODE[t.desk];
  const opened = asDesk
    ? `Request opened · ${desk.label} · ${t.categoryLabel} · ${formatDisplayDateTime(t.createdAt)}`
    : `You opened this request · ${desk.label} · ${t.categoryLabel} · ${formatDisplayDateTime(t.createdAt)}`;
  return (
    <ol className="space-y-3" aria-label="Conversation" data-testid="ticket-thread">
      <SystemLine text={opened} kind="opened" />
      {t.thread.map((m) => (m.kind === "EVENT" ? <SystemLine key={m.id} text={`${m.body} · ${whenLabel(m.createdAt)}`} kind="event" /> : <Bubble key={m.id} m={m} asDesk={asDesk} deskShort={desk.short} />))}
    </ol>
  );
}

function SystemLine({ text, kind }: { text: string; kind: "opened" | "event" }) {
  return (
    <li className="flex justify-center" data-kind={kind} data-testid={kind === "opened" ? "thread-opened" : "thread-event"}>
      <span className="max-w-full rounded-full border border-border bg-card px-3 py-0.5 text-center text-xs text-muted-foreground">{text}</span>
    </li>
  );
}

function Bubble({ m, asDesk, deskShort }: { m: ThreadEntry; asDesk: boolean; deskShort: string }) {
  const note = m.kind === "NOTE";
  const fromDesk = m.kind === "REPLY" || note;
  const mine = asDesk ? fromDesk : !fromDesk;
  const meta = note
    ? `Internal note · ${deskShort} only`
    : fromDesk && !asDesk
      ? `${m.authorName ?? "The desk"} (${deskShort})`
      : !mine
        ? m.authorName
        : asDesk && m.authorName
          ? m.authorName
          : null;
  return (
    <li className={cn("flex gap-2.5", mine ? "justify-end" : "justify-start")} data-kind={m.kind.toLowerCase()} data-testid={`thread-${m.kind.toLowerCase()}`}>
      {!mine ? (
        <span
          className={cn(
            "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
            fromDesk ? "bg-tint text-primary" : "bg-muted text-foreground",
          )}
          aria-hidden
        >
          {fromDesk && !asDesk ? deskShort.slice(0, 2).toUpperCase() : m.authorInitials}
        </span>
      ) : null}
      <div className={cn("flex max-w-[85%] flex-col sm:max-w-[70%]", mine ? "items-end" : "items-start")}>
        <p
          className={cn(
            "rounded-2xl px-3.5 py-2 text-sm break-words whitespace-pre-wrap",
            note
              ? "rounded-br-md border border-warning/60 bg-warning-bg text-foreground"
              : mine
                ? "rounded-br-md bg-primary text-primary-foreground"
                : "rounded-bl-md border border-border bg-card text-foreground",
          )}
          data-testid="thread-body"
        >
          {note ? <span className="mb-0.5 block text-right text-xs font-semibold text-warning-ink">Internal note · {deskShort} only</span> : null}
          {m.body}
        </p>
        <span className="mt-1 text-xs text-muted-foreground tabular-nums">
          {meta && !note ? `${meta} · ` : ""}
          <time dateTime={m.createdAt} title={formatDisplayDateTime(m.createdAt)}>
            {whenLabel(m.createdAt)}
          </time>
        </span>
      </div>
    </li>
  );
}
