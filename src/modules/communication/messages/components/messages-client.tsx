"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bell, BellOff, ChevronLeft, Lock, MessageSquare, MessageSquareX, Plus, Search, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/src/components/app/states/states";
import { Modal } from "@/src/components/app/overlays/modal";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { notifyMessagesChanged } from "@/src/modules/communication/messages/hooks/use-messages-badge";
import {
  composerKeyAction,
  daySeparatorLabel,
  groupByDay,
  listTimeLabel,
  MAX_CONVERSATION_PARTICIPANTS,
  MESSAGE_MAX_LENGTH,
  timeLabel,
} from "@/src/modules/communication/messages/lib/message-rules";
import type {
  ConversationDetail,
  ConversationSummary,
  MessagePerson,
  MessageView,
} from "@/src/modules/communication/messages/lib/message-types";

/** Live updates: check every 2.5 s while visible; 5 s after a quiet minute; nothing while hidden. */
const LIVE_FAST_MS = 2_500;
const LIVE_SLOW_MS = 5_000;
const LIVE_QUIET_MS = 60_000;

async function api<T>(url: string, init?: { method?: string; body?: unknown }): Promise<{ status: number; data: T | null; error: string | null }> {
  const response = await fetch(url, {
    method: init?.method ?? "GET",
    cache: "no-store",
    credentials: "same-origin",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const json = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  return {
    status: response.status,
    data: response.ok ? json : null,
    error: response.ok ? null : (json?.error ?? "Something went wrong. Please try again."),
  };
}

/**
 * Live updates for the open Messages page. Polls the cheap version endpoint
 * (opaque hashes, no text) and calls `onChange` only when something changed:
 * every 2.5 s while the tab is visible, 5 s after a quiet minute, and not at
 * all while it is hidden (an immediate check when it becomes visible again).
 */
function useLiveVersion(
  conversationId: string | null,
  onChange: (changed: { list: boolean; conversation: boolean; gone: boolean }) => void,
) {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let last: { list: string; conversation: string | null } | null = null;
    let lastChangeAt = Date.now();
    const url = conversationId
      ? `/api/messages/version?conversation=${encodeURIComponent(conversationId)}`
      : "/api/messages/version";

    const schedule = () => {
      window.clearTimeout(timer);
      if (cancelled || document.visibilityState !== "visible") return;
      timer = window.setTimeout(tick, Date.now() - lastChangeAt > LIVE_QUIET_MS ? LIVE_SLOW_MS : LIVE_FAST_MS);
    };
    const tick = async () => {
      try {
        const result = await api<{ list: string; conversation: string | null }>(url);
        if (cancelled) return;
        if (result.status === 404) {
          callback.current({ list: true, conversation: false, gone: true });
          return;
        }
        if (result.data) {
          const next = result.data;
          if (last && (next.list !== last.list || next.conversation !== last.conversation)) {
            lastChangeAt = Date.now();
            callback.current({ list: next.list !== last.list, conversation: next.conversation !== last.conversation, gone: false });
          }
          last = next;
        }
      } catch {
        // Offline for a moment: try again on the next tick.
      }
      schedule();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        lastChangeAt = Date.now();
        void tick();
      } else {
        window.clearTimeout(timer);
      }
    };
    void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [conversationId]);
}

function Initials({ text, className }: { text: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-tint text-xs font-semibold text-primary",
        className,
      )}
    >
      {text}
    </span>
  );
}

export function MessagesClient({
  initialConversations,
  initialConversation,
}: {
  initialConversations: ConversationSummary[];
  initialConversation: ConversationDetail | null;
}) {
  const router = useRouter();
  const [conversations, setConversations] = useState(initialConversations);
  const [conversation, setConversation] = useState(initialConversation);
  const [filter, setFilter] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const selectedId = initialConversation?.id ?? null;

  // New server data (navigation, router.refresh) replaces the polled copy.
  const [source, setSource] = useState({ initialConversations, initialConversation });
  if (source.initialConversations !== initialConversations || source.initialConversation !== initialConversation) {
    setSource({ initialConversations, initialConversation });
    setConversations(initialConversations);
    setConversation(initialConversation);
  }

  const refreshList = useCallback(async () => {
    const result = await api<{ conversations: ConversationSummary[] }>("/api/messages/conversations").catch(() => null);
    if (result?.data) setConversations(result.data.conversations);
  }, []);

  const refreshConversation = useCallback(async () => {
    if (!selectedId) return;
    const result = await api<{ conversation: ConversationDetail }>(`/api/messages/conversations/${selectedId}`).catch(() => null);
    if (!result) return;
    if (result.status === 404) {
      router.replace("/messages");
      return;
    }
    if (result.data) setConversation(result.data.conversation);
  }, [selectedId, router]);

  useLiveVersion(selectedId, (changed) => {
    if (changed.gone) {
      router.replace("/messages");
      return;
    }
    if (changed.conversation) void refreshConversation();
    if (changed.list) {
      void refreshList();
      notifyMessagesChanged();
    }
  });

  // Reading: mark read whenever the newest message changes while it is on screen.
  const newestId = conversation?.messages.at(-1)?.id ?? null;
  useEffect(() => {
    if (!selectedId || document.visibilityState !== "visible") return;
    let cancelled = false;
    api(`/api/messages/conversations/${selectedId}/read`, { method: "POST", body: {} })
      .then(() => {
        if (cancelled) return;
        setConversations((list) => list.map((c) => (c.id === selectedId ? { ...c, unread: 0 } : c)));
        notifyMessagesChanged();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedId, newestId]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? conversations.filter((c) => c.title.toLowerCase().includes(q)) : conversations;
  }, [conversations, filter]);

  return (
    <div
      className="grid min-h-[32rem] overflow-hidden rounded-2xl border border-border bg-card shadow-xs lg:h-[calc(100dvh-9.5rem)] lg:grid-cols-[minmax(18rem,24rem)_1fr]"
      data-testid="messages-split"
    >
      {/* List: always on desktop; on phones only when no conversation is open. */}
      <section
        aria-label="Conversations"
        className={cn("flex min-h-0 min-w-0 flex-col border-border lg:border-r", selectedId && "hidden lg:flex")}
      >
        <div className="flex items-center justify-between gap-2 px-4 pt-4">
          <h1 className="font-heading text-lg font-semibold">Messages</h1>
          <Button size="sm" onClick={() => setNewOpen(true)} data-testid="messages-new">
            <Plus />
            New
          </Button>
        </div>
        <div className="relative px-4 py-3">
          <Search className="pointer-events-none absolute top-1/2 left-7 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="pl-9"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-border">
          {visible.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={MessageSquare}
                title={conversations.length === 0 ? "No conversations yet" : "No matches"}
                description={conversations.length === 0 ? "Start one with New. Only the people you add can read it." : undefined}
              />
            </div>
          ) : (
            <ul className="divide-y divide-border" data-testid="messages-list">
              {visible.map((c) => (
                <ConversationRow key={c.id} conversation={c} selected={c.id === selectedId} />
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Conversation: on phones it replaces the list, with a way back. */}
      <section aria-label="Conversation" className={cn("flex min-h-0 min-w-0 flex-col bg-background/40", !selectedId && "hidden lg:flex")}>
        {conversation ? (
          <ConversationPane
            key={conversation.id}
            conversation={conversation}
            onChanged={async () => {
              await Promise.all([refreshConversation(), refreshList()]);
              notifyMessagesChanged();
            }}
            onLeft={() => {
              notifyMessagesChanged();
              router.replace("/messages");
              router.refresh();
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-6">
            <EmptyState
              variant="dashed"
              icon={Lock}
              title="Choose a conversation"
              description="Conversations are private: only the people in them can read them."
            />
          </div>
        )}
      </section>

      <NewConversationDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        onStarted={(id) => {
          setNewOpen(false);
          notifyMessagesChanged();
          router.push(`/messages/${id}`);
          router.refresh();
        }}
      />
    </div>
  );
}

function ConversationRow({ conversation: c, selected }: { conversation: ConversationSummary; selected: boolean }) {
  const preview = c.preview == null ? "" : c.previewFromSelf ? `You: ${c.preview}` : c.previewSender ? `${c.previewSender}: ${c.preview}` : c.preview;
  return (
    <li>
      <Link
        href={`/messages/${c.id}`}
        scroll={false}
        data-conversation-id={c.id}
        aria-current={selected ? "page" : undefined}
        className={cn(
          "flex items-start gap-3 border-l-[3px] border-transparent px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-inset",
          selected && "border-l-primary bg-tint/70",
        )}
      >
        <Initials text={c.initials} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className={cn("truncate text-sm", c.unread > 0 ? "font-semibold" : "font-medium")}>
              {c.title}
              {c.kind === "GROUP" ? <span className="font-normal text-muted-foreground"> · {c.participantCount} people</span> : null}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{listTimeLabel(new Date(c.lastMessageAt))}</span>
          </span>
          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span className={cn("truncate text-sm", c.unread > 0 ? "text-foreground" : "text-muted-foreground")}>{preview}</span>
            <span className="flex shrink-0 items-center gap-1">
              {c.muted ? <BellOff className="size-3.5 text-muted-foreground" aria-label="Muted" /> : null}
              {c.unread > 0 ? (
                <span
                  className="min-w-5 rounded-full bg-primary px-1.5 text-center text-xs font-semibold text-primary-foreground tabular-nums"
                  aria-label={`${c.unread} unread`}
                  data-testid="conversation-unread"
                >
                  {c.unread > 99 ? "99+" : c.unread}
                </span>
              ) : null}
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

function ConversationPane({
  conversation: c,
  onChanged,
  onLeft,
}: {
  conversation: ConversationDetail;
  onChanged: () => Promise<void>;
  onLeft: () => void;
}) {
  const [confirm, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const groups = useMemo(() => groupByDay(c.messages), [c.messages]);
  const others = c.participants.slice(1);

  useEffect(() => {
    const el = scroller.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [c.messages]);

  const toggleMute = async () => {
    setBusy(true);
    const result = await api(`/api/messages/conversations/${c.id}/mute`, { method: "POST", body: { muted: !c.muted } });
    setBusy(false);
    if (result.error) return toast.error(result.error);
    toast.success(c.muted ? "Notifications back on for this conversation." : "Muted. You won't be notified about new messages here.");
    await onChanged();
  };

  const deleteConversation = async () => {
    const ok = await confirm({
      title: "Delete this conversation?",
      description:
        c.kind === "GROUP"
          ? "It disappears from your list and you leave the group; the others keep their copy and see that you left. This can't be undone."
          : `It disappears from your list. ${c.title} keeps their copy. If either of you writes again, it starts fresh for you, without the old messages. This can't be undone.`,
      confirmLabel: "Delete conversation",
      tone: "destructive",
    });
    if (!ok) return;
    setBusy(true);
    const result = await api(`/api/messages/conversations/${c.id}`, { method: "DELETE" });
    setBusy(false);
    if (result.error) return toast.error(result.error);
    toast.success("Conversation deleted.");
    onLeft();
  };

  const deleteMessage = async (m: MessageView) => {
    const ok = await confirm({
      title: "Delete this message?",
      description: "Everyone in the conversation will see “Message deleted” instead.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    const result = await api(`/api/messages/conversations/${c.id}/messages/${m.id}`, { method: "DELETE" });
    if (result.error) return toast.error(result.error);
    await onChanged();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="conversation-pane" data-conversation-id={c.id}>
      <header className="flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-3 sm:px-6">
        <Link
          href="/messages"
          className="inline-flex items-center gap-1 text-sm font-medium text-primary lg:hidden"
          aria-label="Back to messages"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Link>
        <Initials text={c.initials} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold" data-testid="conversation-title">{c.title}</h2>
          <p className="truncate text-xs text-muted-foreground" title={others.map((o) => o.name).join(", ")}>
            {c.kind === "GROUP" ? others.map((o) => o.name).join(", ") : (c.subtitle ?? "")}
          </p>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="conversation-lock">
          <Lock className="size-3.5 text-warning" aria-hidden />
          {c.lockLine}
        </p>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleMute}
            disabled={busy}
            aria-label={c.muted ? "Unmute conversation" : "Mute conversation"}
            title={c.muted ? "Unmute" : "Mute"}
          >
            {c.muted ? <BellOff /> : <Bell />}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={deleteConversation}
            disabled={busy}
            aria-label="Delete conversation"
            title={c.kind === "GROUP" ? "Delete conversation (leave the group)" : "Delete conversation"}
            data-testid="conversation-delete"
          >
            <MessageSquareX />
          </Button>
        </div>
      </header>

      <div
        ref={scroller}
        className="min-h-[16rem] flex-1 overflow-y-auto px-4 py-4 sm:px-6"
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        data-testid="conversation-messages"
        aria-live="polite"
      >
        {groups.map((group) => (
          <div key={group.day} className="space-y-3">
            <div className="flex justify-center py-2">
              <span className="rounded-full border border-border bg-card px-3 py-0.5 text-xs text-muted-foreground">
                {daySeparatorLabel(new Date(group.messages[0]!.createdAt))}
              </span>
            </div>
            {group.messages.map((m) => (
              <MessageBubble
                key={m.id}
                message={m}
                showSender={c.kind === "GROUP"}
                seen={c.seen?.messageId === m.id ? c.seen.label : null}
                onDelete={() => deleteMessage(m)}
              />
            ))}
          </div>
        ))}
      </div>

      <Composer conversationId={c.id} disabled={c.participants.length < 2} onSent={onChanged} />
      {confirmDialog}
    </div>
  );
}

function MessageBubble({
  message: m,
  showSender,
  seen,
  onDelete,
}: {
  message: MessageView;
  showSender: boolean;
  seen: string | null;
  onDelete: () => void;
}) {
  // Only the sender, at any time.
  const deletable = m.mine && m.kind === "MESSAGE" && !m.deleted;

  if (m.kind === "SYSTEM") {
    return (
      <p className="text-center text-xs text-muted-foreground" data-message-id={m.id}>
        {m.body ?? "—"} · {timeLabel(new Date(m.createdAt))}
      </p>
    );
  }

  const text = m.deleted ? "Message deleted" : m.purged ? "Message removed (retention)" : m.body;
  return (
    <div className={cn("group flex gap-2.5", m.mine ? "justify-end" : "justify-start")} data-message-id={m.id} data-mine={m.mine ? "true" : "false"}>
      {!m.mine ? <Initials text={m.senderInitials} className="mt-0.5 size-8" /> : null}
      <div className={cn("flex max-w-[85%] flex-col sm:max-w-[70%]", m.mine ? "items-end" : "items-start")}>
        {showSender && !m.mine ? <span className="mb-0.5 text-xs font-medium text-muted-foreground">{m.senderName}</span> : null}
        <div className="flex items-center gap-1">
          {deletable ? (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={onDelete}
              aria-label="Delete message"
              title="Delete message"
              className="opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
            >
              <Trash2 />
            </Button>
          ) : null}
          <p
            className={cn(
              "rounded-2xl px-3.5 py-2 text-sm break-words whitespace-pre-wrap",
              m.deleted || m.purged
                ? "border border-dashed border-border bg-transparent text-muted-foreground italic"
                : m.mine
                  ? "rounded-br-md bg-primary text-primary-foreground"
                  : "rounded-bl-md border border-border bg-card text-foreground",
            )}
            data-testid="message-body"
          >
            {text}
          </p>
        </div>
        <span className="mt-1 text-xs text-muted-foreground tabular-nums">
          {timeLabel(new Date(m.createdAt))}
          {seen ? <span data-testid="message-seen"> · {seen.toLowerCase()}</span> : null}
        </span>
      </div>
    </div>
  );
}

function Composer({
  conversationId,
  disabled,
  onSent,
}: {
  conversationId: string;
  disabled: boolean;
  onSent: () => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    const result = await api(`/api/messages/conversations/${conversationId}/messages`, { method: "POST", body: { body: text } }).catch(
      () => ({ error: "Could not send. Check your connection and try again." }),
    );
    setSending(false);
    if (result.error) {
      toast.error(result.error);
      return;
    }
    setText("");
    await onSent();
    area.current?.focus();
  };

  return (
    <div className="border-t border-border bg-card px-4 pt-3 pb-3 sm:px-6">
      <form
        className="flex items-end gap-2 rounded-xl border border-input bg-background p-2 focus-within:ring-3 focus-within:ring-[var(--focus-ring)]"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Textarea
          ref={area}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            const action = composerKeyAction({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing });
            if (action === "send") {
              e.preventDefault();
              void send();
            }
          }}
          rows={1}
          maxLength={MESSAGE_MAX_LENGTH}
          disabled={disabled}
          placeholder={disabled ? "Everyone else has left this conversation" : "Write a message…"}
          aria-label="Message"
          data-testid="message-composer"
          className="max-h-40 min-h-9 flex-1 resize-none border-0 bg-transparent px-2 py-1.5 shadow-none focus-visible:ring-0"
        />
        <Button type="submit" size="sm" disabled={disabled || sending || !text.trim()} data-testid="message-send">
          <Send />
          Send
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">
        Enter sends, Shift+Enter adds a line. Messages are encrypted and readable only by the people in this conversation:
        no admin access, not shown in email previews or logs. For HR requests, use the Help desk so they&apos;re tracked.
      </p>
    </div>
  );
}

function NewConversationDialog({
  open,
  onOpenChange,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: (conversationId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MessagePerson[]>([]);
  const [selected, setSelected] = useState<MessagePerson[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  const close = (next: boolean) => {
    if (!next) {
      setQuery("");
      setSelected([]);
      setTitle("");
      setBody("");
    }
    onOpenChange(next);
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api<{ people: MessagePerson[] }>(`/api/messages/people?q=${encodeURIComponent(query)}`)
        .then((r) => {
          if (!cancelled && r.data) setResults(r.data.people);
        })
        .catch(() => {});
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  const isSelected = (id: string) => selected.some((p) => p.userId === id);
  const full = selected.length + 1 >= MAX_CONVERSATION_PARTICIPANTS;
  const toggle = (p: MessagePerson) =>
    setSelected((list) => (list.some((x) => x.userId === p.userId) ? list.filter((x) => x.userId !== p.userId) : full ? list : [...list, p]));

  const start = async () => {
    if (selected.length === 0 || !body.trim()) return;
    setSending(true);
    const result = await api<{ conversationId: string }>("/api/messages/conversations", {
      method: "POST",
      body: { participantUserIds: selected.map((p) => p.userId), title, body },
    }).catch(() => ({ data: null, error: "Could not send. Check your connection and try again.", status: 0 }));
    setSending(false);
    if (result.error || !result.data) return toast.error(result.error ?? "Could not start the conversation.");
    const id = result.data.conversationId;
    close(false);
    onStarted(id);
  };

  return (
    <Modal
      open={open}
      onOpenChange={close}
      title="New conversation"
      description={`Choose up to ${MAX_CONVERSATION_PARTICIPANTS - 1} people. Only the people you add can read it.`}
      footer={
        <>
          <Button variant="outline" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button onClick={start} disabled={sending || selected.length === 0 || !body.trim()} data-testid="new-conversation-send">
            <Send />
            {sending ? "Sending…" : "Send"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {selected.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Selected people">
            {selected.map((p) => (
              <li key={p.userId}>
                <button
                  type="button"
                  onClick={() => toggle(p)}
                  className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-tint px-2.5 py-1 text-xs font-medium text-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]"
                  aria-label={`Remove ${p.name}`}
                >
                  {p.name}
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people"
            aria-label="Search people"
            className="pl-9"
            data-testid="new-conversation-search"
            autoFocus
          />
        </div>
        <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border" aria-label="People">
          {results.length === 0 ? (
            <li className="px-3 py-3 text-sm text-muted-foreground">No one found.</li>
          ) : (
            results.map((p) => (
              <li key={p.userId}>
                <button
                  type="button"
                  onClick={() => toggle(p)}
                  aria-pressed={isSelected(p.userId)}
                  disabled={!isSelected(p.userId) && full}
                  data-person-id={p.userId}
                  className={cn(
                    "flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-inset disabled:opacity-50",
                    isSelected(p.userId) && "bg-tint/70",
                  )}
                >
                  <Initials text={p.initials} className="size-8" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    {p.subtitle ? <span className="block truncate text-xs text-muted-foreground">{p.subtitle}</span> : null}
                  </span>
                  {isSelected(p.userId) ? <span className="text-xs font-medium text-primary">Added</span> : null}
                </button>
              </li>
            ))
          )}
        </ul>
        {selected.length > 1 ? (
          <div className="space-y-1.5">
            <label htmlFor="new-conversation-title" className="text-sm font-medium">
              Group name <span className="font-normal text-muted-foreground">(optional)</span>
            </label>
            <Input id="new-conversation-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <label htmlFor="new-conversation-body" className="text-sm font-medium">
            Message
          </label>
          <Textarea
            id="new-conversation-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={MESSAGE_MAX_LENGTH}
            rows={3}
            data-testid="new-conversation-body"
          />
        </div>
      </div>
    </Modal>
  );
}
