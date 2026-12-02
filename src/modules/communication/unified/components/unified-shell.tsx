"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { BellOff, ChevronDown, Lock, MessageSquare, MessagesSquare, Plus, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/src/components/app/states/states";
import { DESK_BY_CODE, DESKS, type DeskCode } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import {
  type DeskTab,
  DESK_TABS,
  parseDeskTab,
  REQUESTER_STATUS_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
} from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";
import { api, Initials, NewConversationDialog } from "@/src/modules/communication/messages/components/messages-client";
import { notifyMessagesChanged } from "@/src/modules/communication/messages/hooks/use-messages-badge";
import { listTimeLabel } from "@/src/modules/communication/messages/lib/message-rules";
import { DESK_MARK } from "@/src/modules/communication/unified/components/desk-mark";
import { LiveContext, openItemFromPath, useLiveVersion } from "@/src/modules/communication/unified/components/live";
import {
  type DirectRow,
  filterCounts,
  inQueueTab,
  parseFilter,
  type RequestRow,
  UNIFIED_FILTERS,
  type UnifiedFilter,
  type UnifiedRow,
  visibleRows,
} from "@/src/modules/communication/unified/lib/unified-rules";

export type UnifiedShellViewer = {
  userId: string;
  /** Direct messages are on for this person. */
  canMessage: boolean;
  /** Can ask the desks (not Board). */
  canRequest: boolean;
  /** Desks whose queue they work; empty = no Desk queue filter. */
  queueDesks: DeskCode[];
};

const DESK_HINT: Record<DeskCode, string> = {
  HR: "Letters, leave, personal details…",
  ACCOUNTS: "Payslips, pay queries",
  ASSETS: "Equipment, laptops, phones",
};

/**
 * Messages: one list of direct conversations and help requests (and, for
 * desk staff, the desk queue), with the open conversation or request beside
 * it. On phones the list and the open item take turns.
 */
export function UnifiedShell({
  initialRows,
  viewer,
  children,
}: {
  initialRows: UnifiedRow[];
  viewer: UnifiedShellViewer;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [rows, setRows] = useState(initialRows);
  const [source, setSource] = useState(initialRows);
  if (source !== initialRows) {
    setSource(initialRows);
    setRows(initialRows);
  }

  const isHandler = viewer.queueDesks.length > 0;
  const [filter, setFilter] = useState<UnifiedFilter>(() => {
    const f = parseFilter(searchParams.get("filter"));
    if (f === "queue" && !isHandler) return "all";
    if (f === "direct" && !viewer.canMessage) return "all";
    return f;
  });
  const [desk, setDesk] = useState<DeskCode | null>(() => {
    const d = searchParams.get("desk") as DeskCode | null;
    return d && viewer.queueDesks.includes(d) ? d : (viewer.queueDesks[0] ?? null);
  });
  const [tab, setTab] = useState<DeskTab>(() => parseDeskTab(searchParams.get("tab") ?? undefined));
  const [query, setQuery] = useState("");
  const [newDmOpen, setNewDmOpen] = useState(false);

  const open = openItemFromPath(pathname);
  const paneOpen = pathname !== "/messages";

  // ── Live ──────────────────────────────────────────────────────────────
  const listeners = useRef(new Set<() => void>());
  const refreshList = useCallback(async () => {
    const result = await api<{ rows: UnifiedRow[] }>("/api/messages/inbox").catch(() => null);
    if (result?.data) setRows(result.data.rows);
  }, []);
  const subscribe = useCallback((listener: () => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);
  useLiveVersion(open, (changed) => {
    if (changed.gone) {
      router.replace("/messages");
      router.refresh();
      return;
    }
    if (changed.item) for (const listener of listeners.current) listener();
    if (changed.list) {
      void refreshList();
      notifyMessagesChanged();
      notifyInboxChanged();
    }
  });
  const live = useMemo(() => ({ refreshList, subscribe }), [refreshList, subscribe]);

  // ── List ──────────────────────────────────────────────────────────────
  const counts = useMemo(() => filterCounts(rows, viewer.userId), [rows, viewer.userId]);
  const shown = useMemo(
    () => visibleRows(rows, { filter, desk, tab, viewerId: viewer.userId }, query),
    [rows, filter, desk, tab, viewer.userId, query],
  );
  const filters = UNIFIED_FILTERS.filter(
    (f) => (f.id !== "direct" || viewer.canMessage) && (f.id !== "mine" || viewer.canRequest) && (f.id !== "queue" || isHandler),
  );
  const queueRows = useMemo(
    () => rows.filter((r): r is RequestRow => r.type === "request" && r.role === "handler" && (desk === null || r.desk === desk)),
    [rows, desk],
  );

  return (
    <LiveContext.Provider value={live}>
      <div
        className="grid min-h-[32rem] overflow-hidden rounded-2xl border border-border bg-card shadow-xs lg:h-[calc(100dvh-9.5rem)] lg:grid-cols-[minmax(19rem,22rem)_1fr]"
        data-testid="messages-split"
      >
        <section
          aria-label="Conversations and requests"
          className={cn("flex min-h-0 min-w-0 flex-col border-border lg:border-r", paneOpen && "hidden lg:flex")}
        >
          <div className="flex items-center justify-between gap-2 px-4 pt-4">
            <h1 className="font-heading text-lg font-semibold">Messages</h1>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button size="sm" data-testid="messages-new" />}>
                <Plus />
                New
                <ChevronDown className="size-3.5 opacity-70" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72 p-1.5">
                {viewer.canMessage ? (
                  <DropdownMenuItem className="items-start gap-3 rounded-lg p-2.5" onClick={() => setNewDmOpen(true)} data-testid="new-message-person">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary" aria-hidden>
                      <MessageSquare className="size-4" />
                    </span>
                    <span>
                      <span className="block text-sm font-medium">Message a person</span>
                      <span className="block text-xs text-muted-foreground">Private, only the people you add</span>
                    </span>
                  </DropdownMenuItem>
                ) : null}
                {viewer.canRequest
                  ? DESKS.map((d) => (
                      <DropdownMenuItem
                        key={d.code}
                        className="items-start gap-3 rounded-lg p-2.5"
                        onClick={() => router.push(`/messages/r/new?desk=${d.code}`)}
                        data-testid={`new-request-${d.code.toLowerCase()}`}
                      >
                        <span
                          className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold", DESK_MARK[d.code].className)}
                          aria-hidden
                        >
                          {DESK_MARK[d.code].text}
                        </span>
                        <span>
                          <span className="block text-sm font-medium">Request help from {d.short}</span>
                          <span className="block text-xs text-muted-foreground">{DESK_HINT[d.code]}</span>
                        </span>
                      </DropdownMenuItem>
                    ))
                  : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="relative px-4 pt-3">
            <Search className="pointer-events-none absolute top-1/2 left-7 mt-1.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people, requests…"
              aria-label="Search people, requests and request numbers"
              className="pl-9"
              data-testid="messages-search"
            />
          </div>

          <nav aria-label="Show" className="flex flex-wrap gap-1.5 px-4 pt-3">
            {filters.map((f) => {
              const active = f.id === filter;
              const n = counts[f.id];
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  aria-pressed={active}
                  data-testid={`messages-filter-${f.id}`}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]",
                    active ? "border-primary/40 bg-tint text-primary" : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {f.label}
                  {n > 0 ? (
                    <span className="tabular-nums text-primary" aria-label={`${n} unread`}>
                      {n > 99 ? "99+" : n}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {filter === "queue" && isHandler ? (
            <div className="space-y-2 px-4 pt-3">
              {viewer.queueDesks.length > 0 ? (
                <nav aria-label="Desks" className="inline-flex rounded-lg border border-border bg-card p-0.5">
                  {viewer.queueDesks.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setDesk(code)}
                      aria-pressed={code === desk}
                      data-testid={`messages-desk-${code.toLowerCase()}`}
                      className={cn(
                        "rounded-md px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]",
                        code === desk ? "bg-tint text-primary" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {DESK_BY_CODE[code].short}
                    </button>
                  ))}
                </nav>
              ) : null}
              <nav aria-label="Queue" className="flex flex-wrap gap-1">
                {DESK_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    aria-pressed={t.id === tab}
                    data-testid={`desk-tab-${t.id}`}
                    className={cn(
                      "rounded-md px-2 py-0.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]",
                      t.id === tab ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t.label}
                    {t.id !== "resolved" ? (
                      <span className="tabular-nums" data-testid={`desk-count-${t.id}`}>
                        {" "}
                        · {queueRows.filter((r) => inQueueTab(r, t.id, viewer.userId)).length}
                      </span>
                    ) : null}
                  </button>
                ))}
              </nav>
            </div>
          ) : null}

          <div className="mt-3 min-h-0 flex-1 overflow-y-auto border-t border-border">
            {shown.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={MessagesSquare}
                  title={query ? "No matches" : rows.length === 0 ? "Nothing here yet" : "Nothing in this view"}
                  description={
                    query
                      ? undefined
                      : "Message a colleague, or ask HR, Accounts or Assets for help, with New."
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-border" data-testid="messages-list">
                {shown.map((row) =>
                  row.type === "direct" ? (
                    <DirectListRow key={`d:${row.id}`} row={row} selected={open?.kind === "conversation" && open.id === row.id} />
                  ) : (
                    <RequestListRow key={`r:${row.id}`} row={row} viewerId={viewer.userId} selected={open?.kind === "request" && open.id === row.id} />
                  ),
                )}
              </ul>
            )}
          </div>
        </section>

        <section aria-label="Open conversation or request" className={cn("flex min-h-0 min-w-0 flex-col bg-background/40", !paneOpen && "hidden lg:flex")}>
          {children}
        </section>

        {viewer.canMessage ? (
          <NewConversationDialog
            open={newDmOpen}
            onOpenChange={setNewDmOpen}
            onStarted={(id) => {
              setNewDmOpen(false);
              notifyMessagesChanged();
              void refreshList();
              router.push(`/messages/${id}`);
              router.refresh();
            }}
          />
        ) : null}
      </div>
    </LiveContext.Provider>
  );
}

function UnreadPill({ n, testId }: { n: number; testId: string }) {
  if (n <= 0) return null;
  return (
    <span
      className="min-w-5 rounded-full bg-primary px-1.5 text-center text-xs font-semibold text-primary-foreground tabular-nums"
      aria-label={`${n} unread`}
      data-testid={testId}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

const rowClass = (selected: boolean) =>
  cn(
    "flex items-start gap-3 border-l-[3px] border-transparent px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-inset",
    selected && "border-l-primary bg-tint/70",
  );

function DirectListRow({ row: c, selected }: { row: DirectRow; selected: boolean }) {
  const preview = c.preview == null ? "" : c.previewFromSelf ? `You: ${c.preview}` : c.previewSender ? `${c.previewSender}: ${c.preview}` : c.preview;
  return (
    <li>
      <Link
        href={c.href}
        scroll={false}
        data-conversation-id={c.id}
        data-row-type="direct"
        aria-current={selected ? "page" : undefined}
        className={rowClass(selected)}
      >
        <Initials text={c.initials} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className={cn("truncate text-sm", c.unread > 0 ? "font-semibold" : "font-medium")}>
              {c.title}
              {c.kind === "GROUP" ? <span className="font-normal text-muted-foreground"> · {c.participantCount} people</span> : null}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{listTimeLabel(new Date(c.at))}</span>
          </span>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span className={cn("truncate text-sm", c.unread > 0 ? "text-foreground" : "text-muted-foreground")}>{preview}</span>
            <span className="flex shrink-0 items-center gap-1">
              {c.muted ? <BellOff className="size-3.5 text-muted-foreground" aria-label="Muted" /> : null}
              <UnreadPill n={c.unread} testId="conversation-unread" />
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

const SLA_TONE: Record<"success" | "warning" | "destructive", string> = {
  success: "text-success",
  warning: "text-warning-ink",
  destructive: "text-destructive",
};

const SLA_DOT: Record<"success" | "warning" | "destructive", string> = {
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
};

function RequestListRow({ row: r, viewerId, selected }: { row: RequestRow; viewerId: string; selected: boolean }) {
  const requester = r.role === "requester";
  const statusLabel = r.status === "CLOSED" && r.withdrawn ? "Withdrawn" : requester ? REQUESTER_STATUS_LABEL[r.status] : STATUS_LABEL[r.status];
  const tone = STATUS_TONE[r.status];
  const subline = requester
    ? `You · ${DESK_BY_CODE[r.desk].label}${r.assigneeName ? ` · ${r.assigneeName}` : ""}`
    : `${r.requesterName}${r.assigneeUserId === viewerId ? " · assigned to you" : r.assigneeName ? ` · ${r.assigneeName}` : " · unassigned"}`;
  return (
    <li>
      <Link
        href={r.href}
        scroll={false}
        data-ticket-id={r.id}
        data-row-type="request"
        data-role={r.role}
        data-testid="request-row"
        aria-current={selected ? "page" : undefined}
        className={rowClass(selected)}
      >
        <span
          className={cn(
            "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-semibold",
            r.confidential ? "bg-destructive-bg text-destructive" : DESK_MARK[r.desk].className,
          )}
          aria-hidden
        >
          {r.confidential ? <Lock className="size-4" /> : DESK_MARK[r.desk].text}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className={cn("truncate text-sm", r.unread > 0 ? "font-semibold" : "font-medium")}>
              {r.unread > 0 ? <span className="sr-only">Unread: </span> : null}
              {r.subject}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{listTimeLabel(new Date(r.at))}</span>
          </span>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span className="truncate text-xs text-muted-foreground">
              <span className="mr-1 rounded bg-muted px-1 py-px font-mono text-[11px] text-foreground">{r.number}</span>
              {subline}
            </span>
            <UnreadPill n={r.unread} testId="request-unread" />
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {r.confidential ? (
              <Badge variant="destructive">
                <Lock aria-hidden />
                Restricted
              </Badge>
            ) : null}
            <Badge variant={tone} data-testid="ticket-status">
              {statusLabel}
            </Badge>
            {r.progress && !(r.confidential && !requester) ? (
              <span className={cn("inline-flex items-center gap-1 text-xs font-semibold", SLA_TONE[r.progress.tone])} data-testid="request-sla">
                <span className={cn("size-1.5 rounded-full", SLA_DOT[r.progress.tone])} aria-hidden />
                {r.progress.label}
              </span>
            ) : null}
            {!requester && (r.priority === "HIGH" || r.priority === "URGENT") ? (
              <Badge variant={r.priority === "URGENT" ? "destructive" : "warning"}>{r.priority === "URGENT" ? "Urgent" : "High"}</Badge>
            ) : null}
          </span>
        </span>
      </Link>
    </li>
  );
}
