import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, CircleCheck, Lock, Settings2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EmptyState, NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { HelpDeskNotForBoard } from "@/src/modules/communication/helpdesk/components/board-notice";
import { TicketDetailView } from "@/src/modules/communication/helpdesk/components/ticket-detail-view";
import { ConfidentialBadge, TargetMeter, TicketStatusBadge } from "@/src/modules/communication/helpdesk/components/ticket-parts";
import { getDeskQueue, getDeskViewer, getTicketDetail } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { DESKS, type DeskCode, parseDesk } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import { type DeskTab, DESK_TABS, parseDeskTab } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import { whenLabel } from "@/src/modules/communication/inbox/components/inbox-list";

export const metadata: Metadata = {
  title: "Help desk",
};

export const dynamic = "force-dynamic";

function deskHref(p: { desk: DeskCode; tab: DeskTab; ticket?: string | null }) {
  const q = new URLSearchParams({ desk: p.desk });
  if (p.tab !== "open") q.set("tab", p.tab);
  if (p.ticket) q.set("ticket", p.ticket);
  return `/desk?${q.toString()}`;
}

export default async function DeskPage({
  searchParams,
}: {
  searchParams: Promise<{ desk?: string; tab?: string; ticket?: string }>;
}) {
  const [params, viewer] = await Promise.all([searchParams, getDeskViewer()]);
  if (viewer.isBoard) return <HelpDeskNotForBoard />;
  // Desks this person works: the ones they handle, plus HR for a confidential handler.
  const available = DESKS.filter((d) => viewer.desks.includes(d.code) || (d.code === "HR" && viewer.isConfidentialHandler));
  if (available.length === 0) {
    return (
      <NotFoundState
        title="No desk to handle"
        description="You don't work the HR, Accounts or Assets desk. To ask one of them something, use My requests."
        homeHref="/help"
        homeLabel="My requests"
      />
    );
  }
  const requested = parseDesk(params.desk);
  const desk = requested && available.some((d) => d.code === requested) ? requested : available[0]!.code;
  const tab = parseDeskTab(params.tab);
  const [queue, selected] = await Promise.all([
    getDeskQueue(viewer, desk, tab),
    params.ticket ? getTicketDetail(viewer, params.ticket) : Promise.resolve(null),
  ]);
  const detail = selected && selected.access.handle ? selected : null;

  const deskSwitch = (
    <nav aria-label="Desks" className="inline-flex rounded-lg border border-border bg-card p-0.5">
      {available.map((d) => (
        <Link
          key={d.code}
          href={deskHref({ desk: d.code, tab })}
          aria-current={d.code === desk ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]",
            d.code === desk ? "bg-tint text-primary" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {d.short}
        </Link>
      ))}
    </nav>
  );

  const tabs = (
    <nav aria-label="Ticket views" className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2.5">
      {DESK_TABS.map((t) => {
        const active = t.id === tab;
        return (
          <Link
            key={t.id}
            href={deskHref({ desk, tab: t.id })}
            scroll={false}
            aria-current={active ? "page" : undefined}
            data-testid={`desk-tab-${t.id}`}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]",
              active ? "border-primary/40 bg-tint text-primary" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {t.label}
            {t.id !== "resolved" ? <span className="tabular-nums" data-testid={`desk-count-${t.id}`}> · {queue.counts[t.id]}</span> : null}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <PageShell size="xl" className="gap-4 sm:gap-5">
      <PageHeader
        title="Help desk"
        description="Requests from staff to HR, Accounts and Assets, with response-time targets."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {deskSwitch}
            {viewer.canConfigure ? (
              <Button nativeButton={false} variant="outline" size="sm" render={<Link href="/desk/settings" />}>
                <Settings2 />
                Settings
              </Button>
            ) : null}
          </div>
        }
      />

      <div
        className="grid min-h-[32rem] overflow-hidden rounded-2xl border border-border bg-card shadow-xs lg:grid-cols-[minmax(20rem,24rem)_1fr]"
        data-testid="desk-split"
      >
        <div className={cn("min-w-0 border-border lg:border-r", detail && "hidden lg:block")}>
          {tabs}
          {queue.items.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={CircleCheck} title="Nothing here" description="New requests for this desk show up here." />
            </div>
          ) : (
            <ul className="divide-y divide-border" aria-label="Requests" data-testid="desk-list">
              {queue.items.map((item) => {
                const isSelected = item.id === detail?.id;
                return (
                  <li key={item.id}>
                    <Link
                      href={deskHref({ desk, tab, ticket: item.id })}
                      scroll={false}
                      aria-current={isSelected ? "true" : undefined}
                      data-ticket-id={item.id}
                      className={cn(
                        "flex gap-3 border-l-[3px] border-transparent px-4 py-3.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]",
                        isSelected && "border-primary bg-tint hover:bg-tint",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                          item.confidential ? "bg-destructive-bg text-destructive" : "bg-muted text-muted-foreground",
                        )}
                        aria-hidden
                      >
                        {item.confidential ? <Lock className="size-4" /> : <span className="text-xs font-semibold">{item.number.split("-").pop()}</span>}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className={cn("truncate text-sm text-foreground", item.unread ? "font-semibold" : "font-medium")}>
                            {item.unread ? <span className="sr-only">Unread: </span> : null}
                            {item.subject}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{whenLabel(item.lastActivityAt)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {item.number} · {item.requesterName}
                          {item.assigneeName ? ` · ${item.assigneeName}` : " · unassigned"}
                        </span>
                        {item.progress && !item.confidential ? <TargetMeter progress={item.progress} compact label="Resolution target" /> : null}
                        <span className="mt-1.5 flex flex-wrap items-center gap-2">
                          {item.confidential ? <ConfidentialBadge /> : null}
                          {item.status !== "OPEN" && item.status !== "IN_PROGRESS" ? <TicketStatusBadge status={item.status} withdrawn={item.withdrawn} /> : null}
                          {item.priority === "HIGH" || item.priority === "URGENT" ? (
                            <Badge variant={item.priority === "URGENT" ? "destructive" : "warning"}>{item.priority === "URGENT" ? "Urgent" : "High"}</Badge>
                          ) : null}
                          {item.unread ? <span className="size-2 rounded-full bg-primary" aria-hidden title="Unread" /> : null}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className={cn("min-w-0 bg-background/40 p-4 sm:p-6", !detail && "hidden lg:block")}>
          {detail ? (
            <>
              <Link
                href={deskHref({ desk, tab })}
                scroll={false}
                className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-primary lg:hidden"
              >
                <ChevronLeft className="size-4" aria-hidden />
                Back to the desk
              </Link>
              <TicketDetailView t={detail} viewer={viewer} />
            </>
          ) : params.ticket ? (
            <NotFoundState
              title="Request not found"
              description="It doesn't exist, or it isn't one you handle."
              homeHref={deskHref({ desk, tab })}
              homeLabel="Back to the desk"
            />
          ) : (
            <div className="flex h-full items-center justify-center py-16">
              <EmptyState
                variant="dashed"
                title={queue.items.length > 0 ? "Choose a request" : "Nothing to open"}
                description={queue.items.length > 0 ? "Pick one from the list to read and reply." : undefined}
              />
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}
