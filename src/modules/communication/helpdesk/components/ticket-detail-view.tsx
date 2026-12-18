import { Clock3, FileSignature, Info, Lock, MessagesSquare } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/src/components/record/record-shell";
import { formatDisplayDateTime } from "@/src/lib/format";
import { prisma } from "@/lib/prisma";
import {
  ConfidentialBadge,
  PriorityBadge,
  TargetMeter,
  TicketStatusBadge,
  TicketThread,
} from "@/src/modules/communication/helpdesk/components/ticket-parts";
import {
  DeskComposer,
  DeskTicketControls,
  RequesterActions,
  ResolveTicketButton,
  TicketMarkRead,
} from "@/src/modules/communication/helpdesk/components/ticket-client";
import type { DeskViewer, TicketDetail } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { SuggestedSupplies } from "@/src/modules/consumables/components/suggested-supplies";
import { DESK_BY_CODE } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";

function firstName(name: string) {
  return name.split(" ")[0] ?? name;
}

function days(n: number) {
  return `${n} working day${n === 1 ? "" : "s"}`;
}

function ResponseTime({ t }: { t: TicketDetail }) {
  // Computed on the server with the organisation's holidays; null once resolved.
  const resolution = t.progress;
  return (
    <SectionCard icon={Clock3} title="Response time">
      <div className="space-y-3 text-sm" data-testid="ticket-response-time">
        {resolution ? (
          <div>
            <p className="text-xs font-medium text-muted-foreground">Resolution · target {days(t.resolution.targetDays)}</p>
            <TargetMeter progress={resolution} label="Resolution target" />
          </div>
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
        <div>
          <p className="text-xs font-medium text-muted-foreground">First reply · target {days(t.resolution.firstReplyTargetDays)}</p>
          {t.firstReply.progress ? (
            <TargetMeter progress={t.firstReply.progress} label="First-reply target" />
          ) : t.firstReply.repliedAt ? (
            <p className="text-foreground">
              Replied in {t.firstReply.took}
              <span className="text-muted-foreground">
                {" "}
                · {new Date(t.firstReply.repliedAt) <= new Date(t.firstReply.due) ? "on time" : "late"}
              </span>
            </p>
          ) : (
            <p className="text-muted-foreground">No reply before it was resolved</p>
          )}
        </div>
      </div>
    </SectionCard>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] items-start gap-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </div>
  );
}

async function SuggestedLetter({ t, viewer }: { t: TicketDetail; viewer: DeskViewer }) {
  if (!t.suggestsLetter || !t.requesterEmployeeId || !viewer.permissions.includes("people.manage")) return null;
  const templates = await prisma.correspondenceTemplate.findMany({
    where: { organizationId: viewer.organizationId, isActive: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: 50,
  });
  return (
    <SectionCard icon={FileSignature} title="Suggested action">
      <form method="GET" action={`/people/employees/${t.requesterEmployeeId}/documents/new`} className="space-y-3" data-testid="ticket-generate-letter">
        <p className="text-sm text-muted-foreground">
          Generate a letter for {t.requesterName} from a template, pre-filled from their record. It is saved on their file;
          reply here when it is ready.
        </p>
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
    </SectionCard>
  );
}

/**
 * Ticket detail: thread with composer on the left, response time, details
 * and actions on the right (stacked on phones). The same view serves the
 * requester (/help/[id]) and the desk (/desk); what each sees is decided
 * on the server (`getTicketDetail`).
 */
export async function TicketDetailView({ t, viewer }: { t: TicketDetail; viewer: DeskViewer }) {
  const desk = DESK_BY_CODE[t.desk];
  const asDesk = t.access.handle;
  const active = t.status !== "RESOLVED" && t.status !== "CLOSED";

  return (
    <div className="@container space-y-5" data-testid="ticket-detail" data-ticket-id={t.id}>
      <TicketMarkRead ticketId={t.id} unread={t.unread} />
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <TicketStatusBadge status={t.status} requester={!asDesk} withdrawn={t.withdrawn} />
          <Badge variant="default">{desk.label}</Badge>
          {t.confidential ? <ConfidentialBadge /> : null}
          <span>
            {t.number} · opened {formatDisplayDateTime(t.createdAt)}
          </span>
        </div>
        <h2 className="font-heading text-2xl font-semibold tracking-tight text-heading" data-testid="ticket-subject">
          {t.subject}
        </h2>
      </header>

      {/* Side by side only when the pane itself is wide (container query), not the viewport. */}
      <div className="grid gap-5 @3xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-4">
          <SectionCard icon={MessagesSquare} title="Conversation">
            <div className="space-y-4">
              <TicketThread
                entries={t.thread}
                requesterName={t.requesterName}
                deskShort={desk.short}
                viewerIsRequester={!asDesk}
              />
              {asDesk ? (
                t.status === "CLOSED" ? (
                  <p className="text-sm text-muted-foreground">This request is closed.</p>
                ) : (
                  <DeskComposer
                    ticketId={t.id}
                    requesterFirstName={firstName(t.requesterName)}
                    deskShort={desk.short}
                    canReply={active}
                  />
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
                />
              )}
            </div>
          </SectionCard>
          {asDesk ? <SuggestedLetter t={t} viewer={viewer} /> : null}
          {asDesk && t.suggestsSupplies ? (
            <SuggestedSupplies ticketId={t.id} requesterEmployeeId={t.requesterEmployeeId} requesterName={t.requesterName} permissions={viewer.permissions} />
          ) : null}
        </div>

        <aside className="space-y-4" aria-label="Request details">
          <ResponseTime t={t} />
          <SectionCard icon={Info} title="Details">
            <dl className="space-y-2.5">
              <Detail label="Requester">{t.requesterName}</Detail>
              <Detail label="Category">{t.categoryLabel}</Detail>
              {asDesk ? null : <Detail label="Handled by">{t.assigneeName ?? `${desk.short} desk`}</Detail>}
              {asDesk ? null : (
                <Detail label="Priority">
                  <PriorityBadge priority={t.priority} />
                </Detail>
              )}
              <Detail label="Visibility">
                {t.confidential ? (
                  <span className="inline-flex items-center gap-1">
                    <Lock className="size-3.5 text-destructive" aria-hidden />
                    You{asDesk ? ` and ${firstName(t.requesterName)}` : ` and ${t.assigneeName ?? "your handler"}`} only
                  </span>
                ) : (
                  `${desk.label} team`
                )}
              </Detail>
            </dl>
            {asDesk ? (
              <div className="mt-4 border-t border-border pt-4">
                <DeskTicketControls
                  ticketId={t.id}
                  assigneeUserId={t.assigneeUserId}
                  priority={t.priority}
                  options={t.assigneeOptions.map((o) => ({ id: o.id, name: o.name }))}
                  confidential={t.confidential}
                  closed={t.status === "CLOSED"}
                />
              </div>
            ) : null}
          </SectionCard>
          {asDesk && active ? (
            <SectionCard icon={FileSignature} title="Close request">
              <div className="space-y-2">
                <ResolveTicketButton ticketId={t.id} requesterFirstName={firstName(t.requesterName)} autoCloseDays={t.autoCloseDays} />
                <p className="text-xs text-muted-foreground">
                  {firstName(t.requesterName)} is asked to confirm. The request closes after {t.autoCloseDays} days if there is no reply.
                </p>
              </div>
            </SectionCard>
          ) : null}
          {asDesk && t.desk === "HR" ? (
            <p className="rounded-xl border border-warning/50 bg-warning-bg p-3 text-xs text-foreground">
              <Lock className="mr-1 inline size-3.5 text-warning-ink" aria-hidden />
              Confidential categories (grievances, health) go only to the confidential handler the employee chose, and never
              appear in shared queues, counts or reports.
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
