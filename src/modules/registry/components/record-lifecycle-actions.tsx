"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  ArchiveRestore,
  CheckCircle2,
  FileUp,
  Lock,
  LockOpen,
  Paperclip,
  PenLine,
  Replace,
  Trash2,
  Undo2,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  addAttachmentAction,
  correctReferenceAction,
  legalHoldAction,
  moveToRecycleBinAction,
  releaseReservationAction,
  removeAttachmentAction,
  restoreFromRecycleBinAction,
  supersedeAction,
  useReservationAction,
  type LifecycleState,
} from "@/src/modules/registry/actions/registry-lifecycle-actions";
import { AREA, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";

const IDLE: LifecycleState = { status: "idle", message: "" };
type Action = (state: LifecycleState, formData: FormData) => Promise<LifecycleState>;

/**
 * One dialog shape for every controlled change on a record: a short
 * explanation of the consequences, optional extra fields, a required
 * reason where the change needs one, and a clearly labelled confirm button.
 */
function ConfirmDialog({
  trigger,
  title,
  description,
  action,
  hidden,
  children,
  reasonLabel,
  confirmLabel,
  destructive,
  onSuccess,
}: {
  trigger: { label: string; icon: ReactNode; variant?: "outline" | "ghost" | "destructive" | "default" };
  title: string;
  description: ReactNode;
  action: Action;
  hidden: Record<string, string>;
  children?: ReactNode;
  reasonLabel?: string;
  confirmLabel: string;
  destructive?: boolean;
  onSuccess?: (result: LifecycleState) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useToastAction(action, IDLE, (result) => {
    if (result.status === "success") {
      setOpen(false);
      onSuccess?.(result);
    }
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant={trigger.variant ?? "outline"} size="sm" onClick={() => setOpen(true)}>
        {trigger.icon}
        {trigger.label}
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription render={<div />}>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4">
          {Object.entries(hidden).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {children}
          {reasonLabel ? (
            <label className={LABEL}>
              {reasonLabel}
              <Textarea name="reason" className={AREA} rows={3} required minLength={5} maxLength={1000} />
            </label>
          ) : null}
          {state.status === "error" ? (
            <p role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>
              {pending ? "Saving…" : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function UseReservationDialog({ recordId, reference, until }: { recordId: string; reference: string; until: string | null }) {
  return (
    <ConfirmDialog
      trigger={{ label: "Use reservation", icon: <CheckCircle2 />, variant: "default" }}
      title={`Use ${reference}`}
      description={<>Give the document its subject. The reservation becomes an issued reference{until ? ` (held until ${until})` : ""}.</>}
      action={useReservationAction}
      hidden={{ recordId }}
      confirmLabel="Issue it"
    >
      <label className={LABEL}>
        Subject
        <Input name="subject" className="mt-1.5" maxLength={300} required autoComplete="off" />
      </label>
      <label className={LABEL}>
        Description <span className="font-normal text-muted-foreground">(optional)</span>
        <Textarea name="description" className={AREA} rows={3} maxLength={8000} />
      </label>
    </ConfirmDialog>
  );
}

export function ReleaseReservationDialog({ recordId, reference }: { recordId: string; reference: string }) {
  return (
    <ConfirmDialog
      trigger={{ label: "Release", icon: <Undo2 />, variant: "ghost" }}
      title={`Release ${reference}?`}
      description="The reservation ends now. The number is retired and will not be issued to anyone else."
      action={releaseReservationAction}
      hidden={{ recordId }}
      reasonLabel="Reason"
      confirmLabel="Release"
      destructive
    />
  );
}

export function SupersedeDialog({ recordId, reference }: { recordId: string; reference: string }) {
  const router = useRouter();
  const [key] = useState(() => crypto.randomUUID().replaceAll("-", ""));
  return (
    <ConfirmDialog
      trigger={{ label: "Supersede", icon: <Replace /> }}
      title={`Supersede ${reference}?`}
      description={
        <>
          A new reference of the same type is issued with these particulars. {reference} is marked <b>Superseded</b>, keeps its history and points
          to the new one. Its number is never reused.
        </>
      }
      action={supersedeAction}
      hidden={{ recordId, idempotencyKey: key }}
      reasonLabel="Why is it being replaced?"
      confirmLabel="Issue replacement"
      onSuccess={(result) => {
        if (result.recordId) router.push(`/registry/${result.recordId}`);
      }}
    />
  );
}

export function CorrectReferenceDialog({ recordId, reference, version }: { recordId: string; reference: string; version: number }) {
  return (
    <ConfirmDialog
      trigger={{ label: "Correct number", icon: <PenLine /> }}
      title="Correct the registered number"
      description={
        <>
          For a typing mistake in a number that was registered here (not generated). <span className="font-mono">{reference}</span> is kept in the
          history with your reason.
        </>
      }
      action={correctReferenceAction}
      hidden={{ recordId, version: String(version) }}
      reasonLabel="Reason for the correction"
      confirmLabel="Correct"
    >
      <label className={LABEL}>
        Correct number
        <Input name="referenceNumber" className="mt-1.5 font-mono" defaultValue={reference} maxLength={80} required autoComplete="off" />
      </label>
    </ConfirmDialog>
  );
}

export function LegalHoldDialog({ recordId, held }: { recordId: string; held: boolean }) {
  return (
    <ConfirmDialog
      trigger={{ label: held ? "Lift legal hold" : "Legal hold", icon: held ? <LockOpen /> : <Lock />, variant: "ghost" }}
      title={held ? "Lift the legal hold?" : "Place a legal hold?"}
      description={
        held
          ? "The record can then be deleted again under the normal rules."
          : "While on hold the record, its documents and its number cannot be deleted or removed by anyone, including administrators."
      }
      action={legalHoldAction}
      hidden={{ recordId, hold: held ? "false" : "true" }}
      reasonLabel={held ? "Why is the hold being lifted?" : "Reason (investigation, audit, litigation…)"}
      confirmLabel={held ? "Lift hold" : "Place hold"}
    />
  );
}

export function MoveToBinDialog({
  recordId,
  reference,
  blocked,
  linkCount = 0,
}: {
  recordId: string;
  reference: string;
  blocked: string | null;
  linkCount?: number;
}) {
  const router = useRouter();
  if (blocked) {
    return (
      <Button type="button" variant="ghost" size="sm" disabled title={blocked}>
        <Trash2 />
        Delete
      </Button>
    );
  }
  return (
    <ConfirmDialog
      trigger={{ label: "Delete", icon: <Trash2 />, variant: "ghost" }}
      title={`Delete ${reference}?`}
      description={
        <ul className="list-disc space-y-1 pl-4">
          <li>It moves to the recycle bin and disappears from the register, search and exports.</li>
          <li>Its number stays retired and is never issued again.</li>
          <li>Its history and documents are kept; it can be restored.</li>
          {linkCount > 0 ? (
            <li>
              It is linked to {linkCount} other record{linkCount === 1 ? "" : "s"}. The links are kept, but it stops showing on
              those records while it is in the bin.
            </li>
          ) : null}
        </ul>
      }
      action={moveToRecycleBinAction}
      hidden={{ recordId }}
      reasonLabel="Reason"
      confirmLabel="Move to recycle bin"
      destructive
      onSuccess={() => router.push("/registry")}
    />
  );
}

export function RestoreFromBinButton({ recordId }: { recordId: string }) {
  const [, action, pending] = useToastAction(restoreFromRecycleBinAction, IDLE);
  return (
    <form onSubmit={submitKeepingValues(action)}>
      <input type="hidden" name="recordId" value={recordId} />
      <Button type="submit" size="sm" disabled={pending}>
        <ArchiveRestore />
        {pending ? "Restoring…" : "Restore"}
      </Button>
    </form>
  );
}

type AttachmentRow = { id: string; label: string | null; fileName: string; size: string | null; addedBy: string | null; addedOn: string };

export function AttachmentsPanel({
  recordId,
  attachments,
  canEdit,
  legalHold,
}: {
  recordId: string;
  attachments: AttachmentRow[];
  canEdit: boolean;
  legalHold: boolean;
}) {
  const [round, setRound] = useState(0);
  const [state, upload, pending] = useToastAction(addAttachmentAction, IDLE, (result) => {
    if (result.status === "success") setRound((value) => value + 1);
  });
  return (
    <div className="space-y-4">
      {attachments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No documents attached yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {attachments.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <Paperclip className="size-4 text-muted-foreground" aria-hidden />
              <a className="min-w-0 flex-1 truncate font-medium text-primary hover:underline" href={`/registry/${recordId}/attachments/${row.id}`}>
                {row.label ?? row.fileName}
              </a>
              <span className="text-xs text-muted-foreground">
                {row.label ? `${row.fileName} · ` : ""}
                {row.size ? `${row.size} · ` : ""}
                {row.addedBy ?? "—"} · {row.addedOn}
              </span>
              {canEdit && !legalHold ? (
                <ConfirmDialog
                  trigger={{ label: "Remove", icon: <X />, variant: "ghost" }}
                  title={`Remove ${row.label ?? row.fileName}?`}
                  description="The document is hidden from the record. The file is kept under the retention policy and the removal is recorded."
                  action={removeAttachmentAction}
                  hidden={{ attachmentId: row.id }}
                  reasonLabel="Reason"
                  confirmLabel="Remove"
                  destructive
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit ? (
        <form key={round} onSubmit={submitKeepingValues(upload)} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <input type="hidden" name="recordId" value={recordId} />
          <label className={LABEL}>
            Document
            <Input name="file" type="file" className="mt-1.5" required accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp" />
          </label>
          <label className={LABEL}>
            Label <span className="font-normal text-muted-foreground">(optional)</span>
            <Input name="label" className="mt-1.5" maxLength={200} placeholder="e.g. Signed Board paper" />
          </label>
          <Button type="submit" variant="secondary" disabled={pending}>
            <FileUp />
            {pending ? "Uploading…" : "Attach"}
          </Button>
          <span className={`${HINT} sm:col-span-3`}>PDF, Word or image, up to 15 MB. Files are scanned before they are stored.</span>
          {state.status === "error" ? (
            <p role="alert" className="text-sm text-destructive sm:col-span-3">
              {state.message}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
