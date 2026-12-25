"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, CheckCircle2, Lock, RotateCcw, Send, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { Drawer } from "@/src/components/app/overlays/drawer";
import {
  assignHelpRequest,
  confirmHelpRequest,
  deleteHelpRequest,
  deleteHelpRequestAsDesk,
  type DeskFormState,
  markHelpRequestRead,
  reopenHelpRequest,
  replyAsDesk,
  replyAsRequester,
  resolveHelpRequest,
  setHelpRequestPriority,
  withdrawHelpRequest,
} from "@/src/modules/communication/helpdesk/actions/help-desk-actions";
import { PRIORITIES, PRIORITY_LABEL, type TicketPriority } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";
import { composerKeyAction } from "@/src/modules/communication/messages/lib/message-rules";
import { afterChecks, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

/** Enter sends, Shift+Enter adds a line (as in direct messages). */
function enterSends(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (composerKeyAction({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing }) !== "send") return;
  e.preventDefault();
  if (e.currentTarget.value.trim()) e.currentTarget.form?.requestSubmit();
}

const idle: DeskFormState = { status: "idle", message: "" };

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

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
  const [state, action, pending] = useKeepValuesFormAction(replyAsDesk, idle);
  const formRef = useRef<HTMLFormElement>(null);
  useResult(state, () => formRef.current?.reset());
  const note = mode === "note";

  return (
    <form
      ref={formRef}
      onSubmit={action}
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
              "rounded-md px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-50",
              mode === "reply" ? "bg-tint text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Reply to {requesterFirstName}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === "note"}
            onClick={() => setMode("note")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
              mode === "note" ? "bg-warning-bg text-warning-ink" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Lock className="size-3.5" aria-hidden />
            Internal note
          </button>
        </div>
        <span className="text-xs text-muted-foreground">
          {note ? `Only the ${deskShort} desk sees this. ${requesterFirstName} never does.` : `${requesterFirstName} will see this reply. Once sent it can't be changed; send another to correct it.`}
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
        onKeyDown={enterSends}
        data-testid="desk-composer-body"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {note ? (
          <span className="text-xs text-muted-foreground">Notes can&apos;t be changed once added, so the history stays true. To correct one, add another.</span>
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
  canDelete = false,
}: {
  ticketId: string;
  assigneeUserId: string | null;
  priority: TicketPriority;
  options: { id: string; name: string }[];
  confidential: boolean;
  closed: boolean;
  /** Deleting is switched on and the viewer handles this request. */
  canDelete?: boolean;
}) {
  const [assignState, assignAction, assignPending] = useKeepValuesFormAction(assignHelpRequest, idle);
  const [priorityState, priorityAction, priorityPending] = useKeepValuesFormAction(setHelpRequestPriority, idle);
  useResult(assignState);
  useResult(priorityState);
  return (
    <div className="space-y-3">
      <form onSubmit={assignAction}>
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
      <form onSubmit={priorityAction}>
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
      {canDelete ? <DeskDeleteRequest ticketId={ticketId} /> : null}
    </div>
  );
}

/** Desk: delete a request made in error or for testing (asks for the reason). */
function DeskDeleteRequest({ ticketId }: { ticketId: string }) {
  const [asking, setAsking] = useState(false);
  const [state, action, pending] = useKeepValuesFormAction(deleteHelpRequestAsDesk, idle);
  useResult(state);
  if (!asking) {
    return (
      <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setAsking(true)} data-testid="desk-delete-request">
        <Trash2 />
        Delete request
      </Button>
    );
  }
  return (
    <form onSubmit={action} className="space-y-2 rounded-lg border border-destructive/40 p-3" data-testid="desk-delete-request-form">
      <input type="hidden" name="ticketId" value={ticketId} />
      <label className="block text-xs font-medium text-muted-foreground">
        Why delete it?
        <Textarea name="reason" required minLength={3} rows={2} className="mt-1" placeholder="e.g. Raised for testing" />
      </label>
      <p className="text-xs text-muted-foreground">It disappears for everyone, including the requester. The record is kept in the audit trail.</p>
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" size="sm" disabled={pending}>
          {pending ? "Deleting…" : "Delete request"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function ResolveTicketButton({
  ticketId,
  requesterFirstName,
  autoCloseDays,
  compact = false,
}: {
  ticketId: string;
  requesterFirstName: string;
  autoCloseDays: number;
  /** Header button (Messages) rather than full width. */
  compact?: boolean;
}) {
  const [state, action, pending] = useKeepValuesFormAction(resolveHelpRequest, idle, { resetOnSuccess: true });
  const confirm = useConfirmSubmit();
  useResult(state);
  return (
    <form
      
      onSubmit={afterChecks(confirm.handler({
        title: "Mark this request resolved?",
        description: `${requesterFirstName} is asked to confirm. It closes by itself after ${autoCloseDays} days if there is no reply; they can reopen it until then.`,
        confirmLabel: "Mark resolved",
      }), action)}
    >
      <input type="hidden" name="ticketId" value={ticketId} />
      <Button
        type="submit"
        variant={compact ? "default" : "outline"}
        size={compact ? "sm" : "default"}
        className={compact ? undefined : "w-full"}
        disabled={pending}
        data-testid={compact ? "resolve-request-header" : "resolve-request"}
      >
        <CheckCheck />
        {pending ? "Saving…" : compact ? "Resolve" : "Mark resolved"}
      </Button>
      {confirm.dialog}
    </form>
  );
}

/** Requester: reply while open; Confirm resolved / Reopen once resolved. */
export function RequesterActions({
  ticketId,
  number,
  status,
  autoCloseDays,
  canDelete,
  canWithdraw,
  withdrawn,
  showRemoval = true,
}: {
  ticketId: string;
  number: string;
  status: "OPEN" | "IN_PROGRESS" | "WAITING_ON_STAFF" | "RESOLVED" | "CLOSED";
  autoCloseDays: number;
  canDelete: boolean;
  canWithdraw: boolean;
  withdrawn: boolean;
  /** False when Delete / Withdraw sit in the header instead (Messages). */
  showRemoval?: boolean;
}) {
  const [replyState, replyAction, replyPending] = useKeepValuesFormAction(replyAsRequester, idle);
  const [confirmState, confirmAction, confirmPending] = useKeepValuesFormAction(confirmHelpRequest, idle);
  const [reopenState, reopenAction, reopenPending] = useKeepValuesFormAction(reopenHelpRequest, idle);
  const [reopenOpen, setReopenOpen] = useState(false);
  const replyForm = useRef<HTMLFormElement>(null);
  useResult(replyState, () => replyForm.current?.reset());
  useResult(confirmState);
  useResult(reopenState, () => setReopenOpen(false));

  if (status === "CLOSED") {
    return (
      <p className="text-sm text-muted-foreground" data-testid="requester-closed">
        {withdrawn ? "You withdrew this request." : "This request is closed."} If you need more help, start a new request.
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
          <form onSubmit={confirmAction}>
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
            <form id={`reopen-${ticketId}`} onSubmit={reopenAction} className="space-y-2">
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
    <>
    <form ref={replyForm} onSubmit={replyAction} className="rounded-xl border border-border bg-card p-3" data-testid="requester-composer">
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
        onKeyDown={enterSends}
        data-testid="requester-composer-body"
      />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Sent replies can&apos;t be changed, because the desk has already been told. To correct one, send another.</span>
        <Button type="submit" disabled={replyPending}>
          <Send />
          {replyPending ? "Sending…" : "Send"}
        </Button>
      </div>
    </form>
    {showRemoval && (canDelete || canWithdraw) ? (
      <div className="mt-3 flex flex-wrap items-center gap-3" data-testid="requester-removal">
        {canDelete ? <DeleteRequestButton ticketId={ticketId} number={number} redirectTo="/messages" /> : null}
        {canWithdraw ? <WithdrawRequestButton ticketId={ticketId} /> : null}
        <span className="text-xs text-muted-foreground">
          {canDelete ? "Nobody has replied yet, so you can delete it." : "No longer needed? Withdraw it; the desk is told."}
        </span>
      </div>
    ) : null}
    </>
  );
}

/**
 * Requester: delete a request nobody on the desk has replied to or acted
 * on. The server checks again and refuses once the desk has engaged.
 */
export function DeleteRequestButton({
  ticketId,
  number,
  size = "default",
  redirectTo,
}: {
  ticketId: string;
  number: string;
  size?: "default" | "sm";
  /** Where to go afterwards (the ticket page no longer exists). */
  redirectTo?: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useKeepValuesFormAction(deleteHelpRequest, idle, { resetOnSuccess: true });
  const confirm = useConfirmSubmit();
  const last = useRef<DeskFormState | null>(null);
  useEffect(() => {
    if (state === last.current || state.status === "idle") return;
    last.current = state;
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      notifyInboxChanged();
      router.refresh();
    }
  }, [state, router]);
  return (
    <form
      
      onSubmit={afterChecks(confirm.handler({
        title: `Delete request ${number}?`,
        description: "Nobody has replied yet; it will be removed completely, with its messages and notifications. This cannot be undone.",
        confirmLabel: "Delete request",
        tone: "destructive",
      }), action)}
    >
      <input type="hidden" name="ticketId" value={ticketId} />
      {redirectTo ? <input type="hidden" name="returnTo" value={redirectTo} /> : null}
      <Button type="submit" variant="outline" size={size} disabled={pending} data-testid="delete-request">
        <Trash2 />
        {pending ? "Deleting…" : "Delete request"}
      </Button>
      {confirm.dialog}
    </form>
  );
}

/** Requester: withdraw a request the desk has already worked on. */
export function WithdrawRequestButton({ ticketId, size = "default" }: { ticketId: string; size?: "default" | "sm" }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useKeepValuesFormAction(withdrawHelpRequest, idle);
  useResult(state, () => setOpen(false));
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="outline" size={size} data-testid="withdraw-request">
          <Undo2 />
          Withdraw request
        </Button>
      }
      title="Withdraw this request"
      description="Tell the desk you no longer need it. It closes; the conversation is kept, read-only."
      footer={
        <Button type="submit" form={`withdraw-${ticketId}`} disabled={pending}>
          {pending ? "Withdrawing…" : "Withdraw request"}
        </Button>
      }
    >
      <form id={`withdraw-${ticketId}`} onSubmit={action} className="space-y-2">
        <input type="hidden" name="ticketId" value={ticketId} />
        <label htmlFor={`withdraw-reason-${ticketId}`} className="text-sm font-medium">
          Reason (optional)
        </label>
        <Textarea id={`withdraw-reason-${ticketId}`} name="reason" rows={4} maxLength={5000} placeholder="e.g. Sorted it out with my manager." />
      </form>
    </Drawer>
  );
}
