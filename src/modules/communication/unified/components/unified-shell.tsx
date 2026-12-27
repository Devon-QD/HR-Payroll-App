"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Archive, BellOff, Check, CheckSquare, ChevronDown, Heart, Lock, MessageSquare, MessagesSquare, MoreHorizontal, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";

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
import { BulkBar, RowCheck } from "@/src/modules/communication/archive/components/bulk-bar";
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
import { useNotifications } from "@/src/modules/notifications/context/notification-provider";
import { deleteMessageItems, setMessagesArchived } from "@/src/modules/communication/unified/actions/unified-actions";
import {
  canArchive,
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
  /** The organisation has thank-you notes on. */
  canThank: boolean;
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
  // The URL names a view (old links, ?filter=…); otherwise the view this tab
  // last used, so opening an item never resets the list.
  const fromUrl = searchParams.get("filter") !== null;
  const [filter, setFilterState] = useState<UnifiedFilter>(() => {
    const f = fromUrl ? parseFilter(searchParams.get("filter")) : (rememberedView?.filter ?? "all");
    if (f === "queue" && !isHandler) return "all";
    if (f === "direct" && !viewer.canMessage) return "all";
    return f;
  });
  const [desk, setDeskState] = useState<DeskCode | null>(() => {
    const d = (fromUrl ? searchParams.get("desk") : rememberedView?.desk) as DeskCode | null;
    return d && viewer.queueDesks.includes(d) ? d : (viewer.queueDesks[0] ?? null);
  });
  const [tab, setTabState] = useState<DeskTab>(() =>
    fromUrl ? parseDeskTab(searchParams.get("tab") ?? undefined) : (rememberedView?.tab ?? parseDeskTab(undefined)),
  );
  useEffect(() => {
    rememberedView = { filter, desk, tab };
  }, [filter, desk, tab]);
  const setFilter = setFilterState;
  const setDesk = setDeskState;
  const setTab = setTabState;
  const [query, setQuery] = useState("");
  const [newDmOpen, setNewDmOpen] = useState(false);
  // Picking several rows to archive or delete (conversations and my own requests).
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [bulkPending, startBulk] = useTransition();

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
  // A new message in the open chat: let the bell see it now, so it is marked
  // read quietly instead of popping up (open-chat-suppression.ts). The
  // notification is written just after the message, so look once more soon.
  const { refresh: refreshBell } = useNotifications();
  const [goneHrefs, setGoneHrefs] = useState<ReadonlySet<string>>(() => new Set());
  const bellTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(bellTimer.current), []);
  useLiveVersion(open, (changed) => {
    if (changed.item || changed.list) {
      void refreshBell();
      window.clearTimeout(bellTimer.current);
      bellTimer.current = window.setTimeout(() => void refreshBell(), 1_500);
    }
    if (changed.gone) {
      // Never open this one again by itself (the list may still hold it
      // until it reloads), and reload the list now.
      if (open) setGoneHrefs((current) => new Set(current).add(pathname));
      void refreshList();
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
  const archivedKeys = useMemo(() => new Set(rows.filter((r) => r.archived).map(rowKey)), [rows]);
  const live = useMemo(() => ({ refreshList, subscribe, archived: archivedKeys }), [refreshList, subscribe, archivedKeys]);

  // ── List ──────────────────────────────────────────────────────────────
  const counts = useMemo(() => filterCounts(rows, viewer.userId), [rows, viewer.userId]);
  const shown = useMemo(
    () => visibleRows(rows, { filter, desk, tab, viewerId: viewer.userId }, query),
    [rows, filter, desk, tab, viewer.userId, query],
  );
  const filters = UNIFIED_FILTERS.filter(
    (f) => (f.id !== "direct" || viewer.canMessage) && (f.id !== "mine" || viewer.canRequest) && (f.id !== "queue" || isHandler),
  );
  // Desktop: /messages opens the most recent conversation or request in the
  // pane, so it looks like the conversation view. Phones keep the list first.
  const wide = useWideScreen();
  const firstHref = shown.find((r) => !goneHrefs.has(r.href))?.href ?? null;
  const showDeletedBanner = searchParams.get("deleted") !== null;
  useEffect(() => {
    if (pathname !== "/messages" || !wide || !firstHref || showDeletedBanner) return;
    router.replace(firstHref, { scroll: false });
  }, [pathname, wide, firstHref, showDeletedBanner, router]);

  const selectable = useMemo(() => shown.filter(canArchive), [shown]);
  const pickedRows = selectable.filter((r) => picked.has(rowKey(r)));
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  const toggle = (row: UnifiedRow) =>
    setPicked((current) => {
      const next = new Set(current);
      const key = rowKey(row);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const pickedSelection = () => ({
    direct: pickedRows.filter((r) => r.type === "direct").map((r) => r.id),
    requests: pickedRows.filter((r) => r.type === "request").map((r) => r.id),
  });
  const afterBulk = (result: { status: "success" | "error"; message: string }) => {
    if (result.status === "error") toast.error(result.message);
    else toast.success(result.message);
    stopSelecting();
    void refreshList();
    notifyMessagesChanged();
    notifyInboxChanged();
    // The open item may have gone (deleted) or moved (archived): show the list again.
    if (open && pickedRows.some((r) => r.id === open.id)) router.replace("/messages");
    router.refresh();
  };
  const runArchive = () =>
    startBulk(async () => {
      afterBulk(await setMessagesArchived(pickedSelection(), filter !== "archived"));
    });
  const runDelete = () =>
    startBulk(async () => {
      afterBulk(await deleteMessageItems(pickedSelection()));
    });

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
            <span className="ml-auto" />
            {selectable.length > 0 && !selecting ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => setSelecting(true)} data-testid="messages-select">
                <CheckSquare />
                Select
              </Button>
            ) : null}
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
                {viewer.canThank ? (
                  <DropdownMenuItem className="items-start gap-3 rounded-lg p-2.5" onClick={() => router.push("/me/thanks")} data-testid="new-thanks">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-tint text-primary" aria-hidden>
                      <Heart className="size-4" />
                    </span>
                    <span>
                      <span className="block text-sm font-medium">Say thanks</span>
                      <span className="block text-xs text-muted-foreground">A short private note to someone who helped</span>
                    </span>
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="flex items-center gap-2 px-4 pt-3">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search people, requests…"
                aria-label="Search people, requests and request numbers"
                className="pl-9"
                data-testid="messages-search"
              />
            </div>
            {/* The views (All, Direct, My requests, Desk queue, Archived)
                live behind ⋯; the current one shows as a chip below. */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className={cn("relative shrink-0", filter !== "all" && "border-primary/40 bg-tint text-primary")}
                    aria-label={`Show: ${filters.find((f) => f.id === filter)?.label ?? "All"}`}
                    data-testid="messages-filter-menu"
                    data-filter={filter}
                  />
                }
              >
                <MoreHorizontal className="size-4" aria-hidden />
                {filters.some((f) => f.id !== filter && f.id !== "all" && counts[f.id] > 0) ? (
                  <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary" />
                ) : null}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                {filters.map((f) => {
                  const active = f.id === filter;
                  const n = counts[f.id];
                  return (
                    <DropdownMenuItem
                      key={f.id}
                      onClick={() => {
                        setFilter(f.id);
                        setPicked(new Set());
                      }}
                      data-testid={`messages-filter-${f.id}`}
                      data-active={active ? "true" : undefined}
                      className={cn(active && "font-semibold text-primary")}
                    >
                      <Check className={cn("size-4", active ? "opacity-100" : "opacity-0")} aria-hidden />
                      {f.id === "archived" ? <Archive className="size-3.5" aria-hidden /> : null}
                      <span className="flex-1">{f.label}</span>
                      {n > 0 ? (
                        <span className="tabular-nums text-xs text-primary" aria-label={`${n} unread`}>
                          {n > 99 ? "99+" : n}
                        </span>
                      ) : null}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {filter !== "all" ? (
            <div className="px-4 pt-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-tint py-0.5 pr-1 pl-2.5 text-xs font-medium text-primary">
                {filters.find((f) => f.id === filter)?.label}
                <button
                  type="button"
                  onClick={() => {
                    setFilter("all");
                    setPicked(new Set());
                  }}
                  className="inline-flex size-5 items-center justify-center rounded-full hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  aria-label="Show all"
                  data-testid="messages-filter-clear"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            </div>
          ) : null}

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
                        "rounded-md px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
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
                      "rounded-md px-2 py-0.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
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

          {selecting ? (
            <BulkBar
              className="mt-3 border-t"
              count={pickedRows.length}
              total={selectable.length}
              archivedView={filter === "archived"}
              pending={bulkPending}
              onSelectAll={() => setPicked(new Set(selectable.map(rowKey)))}
              onCancel={stopSelecting}
              onArchive={runArchive}
              onDelete={runDelete}
              deleteTitle={`Delete ${pickedRows.length === 1 ? "this item" : `${pickedRows.length} items`}?`}
              deleteDescription={
                <>
                  Items are deleted from your side only; the other side keeps their copy. A request of yours that is still open is
                  withdrawn too, so the desk knows it is no longer needed. Anything new brings an item back.
                </>
              }
            />
          ) : null}

          <div className={cn("min-h-0 flex-1 overflow-y-auto border-border", selecting ? "" : "mt-3 border-t")}>
            {shown.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={MessagesSquare}
                  title={query ? "No matches" : filter === "archived" ? "Nothing archived" : rows.length === 0 ? "Nothing here yet" : "Nothing in this view"}
                  description={
                    query
                      ? undefined
                      : filter === "archived"
                        ? "Archived conversations and requests show here. Anything new brings them back to your list."
                        : "Message a colleague, or ask HR, Accounts or Assets for help, with New."
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-border" data-testid="messages-list">
                {shown.map((row) => {
                  const pick = selecting && canArchive(row) ? { checked: picked.has(rowKey(row)), onToggle: () => toggle(row) } : null;
                  return row.type === "direct" ? (
                    <DirectListRow key={`d:${row.id}`} row={row} selected={open?.kind === "conversation" && open.id === row.id} pick={pick} />
                  ) : (
                    <RequestListRow key={`r:${row.id}`} row={row} viewerId={viewer.userId} selected={open?.kind === "request" && open.id === row.id} pick={pick} />
                  );
                })}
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

/** The list view this browser tab last used (survives the shell remounting). */
let rememberedView: { filter: UnifiedFilter; desk: DeskCode | null; tab: DeskTab } | null = null;

const WIDE_QUERY = "(min-width: 1024px)";

/** The list and the pane sit side by side (Tailwind lg). */
function useWideScreen(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(WIDE_QUERY);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false,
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

const rowKey = (row: UnifiedRow) => `${row.type === "direct" ? "d" : "r"}:${row.id}`;

type Pick = { checked: boolean; onToggle: () => void } | null;

/** A list row: a link, or while selecting a tick box covering the whole row. */
function RowLink({
  href,
  pick,
  selected,
  className,
  children,
  data,
}: {
  href: string;
  pick: Pick;
  selected: boolean;
  className: string;
  children: ReactNode;
  data: Record<string, string>;
}) {
  if (pick) {
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={pick.checked}
        onClick={pick.onToggle}
        className={cn(className, "w-full text-left", pick.checked && "bg-tint/70")}
        {...data}
      >
        <RowCheck checked={pick.checked} />
        {children}
      </button>
    );
  }
  return (
    <Link href={href} scroll={false} aria-current={selected ? "page" : undefined} className={className} {...data}>
      {children}
    </Link>
  );
}

const rowClass = (selected: boolean) =>
  cn(
    "flex items-start gap-3 border-l-[3px] border-transparent px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-inset",
    selected && "border-l-primary bg-tint/70",
  );

function DirectListRow({ row: c, selected, pick }: { row: DirectRow; selected: boolean; pick: Pick }) {
  const preview = c.preview == null ? "" : c.previewFromSelf ? `You: ${c.preview}` : c.previewSender ? `${c.previewSender}: ${c.preview}` : c.preview;
  return (
    <li>
      <RowLink href={c.href} pick={pick} selected={selected} className={rowClass(selected)} data={{ "data-conversation-id": c.id, "data-row-type": "direct" }}>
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
      </RowLink>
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

function RequestListRow({ row: r, viewerId, selected, pick }: { row: RequestRow; viewerId: string; selected: boolean; pick: Pick }) {
  const requester = r.role === "requester";
  const statusLabel = r.status === "CLOSED" && r.withdrawn ? "Withdrawn" : requester ? REQUESTER_STATUS_LABEL[r.status] : STATUS_LABEL[r.status];
  const tone = STATUS_TONE[r.status];
  const subline = requester
    ? `You · ${DESK_BY_CODE[r.desk].label}${r.assigneeName ? ` · ${r.assigneeName}` : ""}`
    : `${r.requesterName}${r.assigneeUserId === viewerId ? " · assigned to you" : r.assigneeName ? ` · ${r.assigneeName}` : " · unassigned"}`;
  return (
    <li>
      <RowLink
        href={r.href}
        pick={pick}
        selected={selected}
        className={rowClass(selected)}
        data={{ "data-ticket-id": r.id, "data-row-type": "request", "data-role": r.role, "data-testid": "request-row" }}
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
              <span className="mr-1 rounded bg-muted px-1 py-px font-mono text-xs text-foreground">{r.number}</span>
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
      </RowLink>
    </li>
  );
}
