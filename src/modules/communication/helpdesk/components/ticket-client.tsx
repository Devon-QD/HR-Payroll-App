"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, CheckCircle2, Lock, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { Drawer } from "@/src/components/app/overlays/drawer";
import {
  assignHelpRequest,
  confirmHelpRequest,
  type DeskFormState,
  markHelpRequestRead,
  reopenHelpRequest,
  replyAsDesk,
  replyAsRequester,
  resolveHelpRequest,
  setHelpRequestPriority,
} from "@/src/modules/communication/helpdesk/actions/help-desk-actions";
import { PRIORITIES, PRIORITY_LABEL, type TicketPriority } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";

const idle: DeskFormState = { status: "idle", message: "" };

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]";

/** Toast the result, refresh the page and the sidebar badge. */
function useResult(state: DeskFormState, onSuccess?: () => void) {
  const router = useRouter();
  const last = useRef<DeskFormState | null>(null);
  useEffect(() => {
    if (state === last.current || state.status === "idle") return;
    last.current = state;
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      onSuccess?.();
      notifyInboxChanged();
      router.refresh();
    }
  }, [state, router, onSuccess]);
}

/** Opening a ticket marks it read for the viewer. */
export function TicketMarkRead({ ticketId, unread }: { ticketId: string; unread: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!unread) return;
    let cancelled = false;
    markHelpRequestRead(ticketId)
      .then(() => {
        if (cancelled) return;
        notifyInboxChanged();
        router.refresh();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ticketId, unread, router]);
  return null;
}

/**
 * Desk composer: Reply (the requester sees it) or Internal note (desk
 * only), clearly styled apart. No attach button: attachments wait for
 * malware scanning.
 */
export function DeskComposer({
  ticketId,
  requesterFirstName,
  deskShort,
  canReply,
}: {
  ticketId: string;
  requesterFirstName: string;
  deskShort: string;
  /** False once resolved / closed: notes only. */
  canReply: boolean;
}) {
  const [mode, setMode] = useState<"reply" | "note">(canReply ? "reply" : "note");
  const [state, action, pending] = useActionState(replyAsDesk, idle);
  const formRef = useRef<HTMLFormElement>(null);
  useResult(state, () => formRef.current?.reset());
  const note = mode === "note";

  return (
    <form
      ref={formRef}
      action={action}
      className={cn(
        "rounded-xl border p-3 transition-colors",
        note ? "border-warning/60 bg-warning-bg" : "border-border bg-card",
      )}
      data-testid="desk-composer"
      data-mode={mode}
    >
      <input type="hidden" name="ticketId" value={ticketId} />
      <input type="hidden" name="mode" value={mode} />
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Message type" className="inline-flex rounded-lg border border-border bg-card p-0.5">
          <button
            type="button"
            role="radio"
            aria-checked={mode === "reply"}
            disabled={!canReply}
            onClick={() => setMode("reply")}
            className={cn(
              "rounded-md px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50",
              mode === "reply" ? "bg-tint text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Reply
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === "note"}
            onClick={() => setMode("note")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--focus-ring)]",
              mode === "note" ? "bg-warning-bg text-warning-ink" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Lock className="size-3.5" aria-hidden />
            Internal note
          </button>
        </div>
        <span className="text-xs text-muted-foreground">
          {note ? `Only the ${deskShort} desk sees this. ${requesterFirstName} never does.` : `${requesterFirstName} will see this reply.`}
        </span>
      </div>
      <label htmlFor={`composer-${ticketId}`} className="sr-only">
        {note ? "Internal note" : `Reply to ${requesterFirstName}`}
      </label>
      <Textarea
        id={`composer-${ticketId}`}
        name="body"
        required
        rows={3}
        maxLength={5000}
        placeholder={note ? "Add an internal note…" : `Reply to ${requesterFirstName}…`}
        className="bg-card"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {note ? (
          <span />
        ) : (
          <label className="inline-flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" name="waitOnStaff" className="size-4 accent-[var(--primary)]" />
            Wait for {requesterFirstName}’s answer
          </label>
        )}
        <Button type="submit" disabled={pending} variant={note ? "outline" : "default"}>
          <Send />
          {pending ? "Sending…" : note ? "Add note" : "Send"}
        </Button>
      </div>
    </form>
  );
}

/** Assignee and priority: change saves straight away. */
export function DeskTicketControls({
  ticketId,
  assigneeUserId,
  priority,
  options,
  confidential,
  closed,
}: {
  ticketId: string;
  assigneeUserId: string | null;
  priority: TicketPriority;
  options: { id: string; name: string }[];
  confidential: boolean;
  closed: boolean;
}) {
  const [assignState, assignAction, assignPending] = useActionState(assignHelpRequest, idle);
  const [priorityState, priorityAction, priorityPending] = useActionState(setHelpRequestPriority, idle);
  useResult(assignState);
  useResult(priorityState);
  return (
    <div className="space-y-3">
      <form action={assignAction}>
        <input type="hidden" name="ticketId" value={ticketId} />
        <label htmlFor={`assignee-${ticketId}`} className="text-xs font-medium text-muted-foreground">
          Assignee
        </label>
        <select
          key={`assignee-${assigneeUserId ?? "none"}`}
          id={`assignee-${ticketId}`}
          name="assigneeUserId"
          className={cn(selectClass, "mt-1")}
          defaultValue={assigneeUserId ?? ""}
          disabled={assignPending || closed}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
          data-testid="ticket-assignee"
        >
          {confidential ? null : <option value="">Unassigned (desk)</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </form>
      <form action={priorityAction}>
        <input type="hidden" name="ticketId" value={ticketId} />
        <label htmlFor={`priority-${ticketId}`} className="text-xs font-medium text-muted-foreground">
          Priority
        </label>
        <select
          key={`priority-${priority}`}
          id={`priority-${ticketId}`}
          name="priority"
          className={cn(selectClass, "mt-1")}
          defaultValue={priority}
          disabled={priorityPending || closed}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
          data-testid="ticket-priority"
        >
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
      </form>
    </div>
  );
}

export function ResolveTicketButton({ ticketId, requesterFirstName, autoCloseDays }: { ticketId: string; requesterFirstName: string; autoCloseDays: number }) {
  const [state, action, pending] = useActionState(resolveHelpRequest, idle);
  const confirm = useConfirmSubmit();
  useResult(state);
  return (
    <form
      action={action}
      onSubmit={confirm.handler({
        title: "Mark this request resolved?",
        description: `${requesterFirstName} is asked to confirm. It closes by itself after ${autoCloseDays} days if there is no reply; they can reopen it until then.`,
        confirmLabel: "Mark resolved",
      })}
    >
      <input type="hidden" name="ticketId" value={ticketId} />
      <Button type="submit" variant="outline" className="w-full" disabled={pending}>
        <CheckCheck />
        {pending ? "Saving…" : "Mark resolved"}
      </Button>
      {confirm.dialog}
    </form>
  );
}

/** Requester: reply while open; Confirm resolved / Reopen once resolved. */
export function RequesterActions({
  ticketId,
  status,
  autoCloseDays,
}: {
  ticketId: string;
  status: "OPEN" | "IN_PROGRESS" | "WAITING_ON_STAFF" | "RESOLVED" | "CLOSED";
  autoCloseDays: number;
}) {
  const [replyState, replyAction, replyPending] = useActionState(replyAsRequester, idle);
  const [confirmState, confirmAction, confirmPending] = useActionState(confirmHelpRequest, idle);
  const [reopenState, reopenAction, reopenPending] = useActionState(reopenHelpRequest, idle);
  const [reopenOpen, setReopenOpen] = useState(false);
  const replyForm = useRef<HTMLFormElement>(null);
  useResult(replyState, () => replyForm.current?.reset());
  useResult(confirmState);
  useResult(reopenState, () => setReopenOpen(false));

  if (status === "CLOSED") {
    return (
      <p className="text-sm text-muted-foreground" data-testid="requester-closed">
        This request is closed. If you need more help, start a new request.
      </p>
    );
  }

  if (status === "RESOLVED") {
    return (
      <section
        className="space-y-3 rounded-xl border border-success/40 bg-success-bg p-4"
        aria-label="Is this resolved?"
        data-testid="requester-resolve-actions"
      >
        <p className="text-sm text-foreground">
          The desk marked this resolved. Is everything sorted? It closes by itself after {autoCloseDays} days.
        </p>
        <div className="flex flex-wrap gap-2">
          <form action={confirmAction}>
            <input type="hidden" name="ticketId" value={ticketId} />
            <Button type="submit" disabled={confirmPending}>
              <CheckCircle2 />
              {confirmPending ? "Saving…" : "Confirm resolved"}
            </Button>
          </form>
          <Drawer
            open={reopenOpen}
            onOpenChange={setReopenOpen}
            trigger={
              <Button type="button" variant="outline">
                <RotateCcw />
                Reopen
              </Button>
            }
            title="Reopen this request"
            description="Tell the desk what is still not right."
            footer={
              <Button type="submit" form={`reopen-${ticketId}`} disabled={reopenPending}>
                {reopenPending ? "Reopening…" : "Reopen request"}
              </Button>
            }
          >
            <form id={`reopen-${ticketId}`} action={reopenAction} className="space-y-2">
              <input type="hidden" name="ticketId" value={ticketId} />
              <label htmlFor={`reopen-body-${ticketId}`} className="text-sm font-medium">
                What is still needed?
              </label>
              <Textarea id={`reopen-body-${ticketId}`} name="body" required rows={5} maxLength={5000} />
            </form>
          </Drawer>
        </div>
      </section>
    );
  }

  return (
    <form ref={replyForm} action={replyAction} className="rounded-xl border border-border bg-card p-3" data-testid="requester-composer">
      <input type="hidden" name="ticketId" value={ticketId} />
      <label htmlFor={`reply-${ticketId}`} className="sr-only">
        Your reply
      </label>
      <Textarea
        id={`reply-${ticketId}`}
        name="body"
        required
        rows={3}
        maxLength={5000}
        placeholder={status === "WAITING_ON_STAFF" ? "Answer the desk…" : "Add more information…"}
        className="bg-card"
      />
      <div className="mt-2 flex justify-end">
        <Button type="submit" disabled={replyPending}>
          <Send />
          {replyPending ? "Sending…" : "Send"}
        </Button>
      </div>
    </form>
  );
}
