"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, BellRing, Download, FileText, ImageIcon, Paperclip, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { Modal } from "@/src/components/app/overlays/modal";
import {
  type AnnouncementFormState,
  archiveAnnouncement,
  deleteAnnouncement,
  remindAnnouncement,
  removeAnnouncementAttachment,
  uploadAnnouncementAttachment,
} from "@/src/modules/communication/announcements/actions/manage-announcements";
import type { RecipientTrackingRow } from "@/src/modules/communication/announcements/data/get-announcements";
import { afterChecks, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: AnnouncementFormState = { status: "idle", message: "" };

function useResult(state: AnnouncementFormState, after?: () => void) {
  const router = useRouter();
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      after?.();
      router.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function AcknowledgementTracking({
  announcementId,
  version,
  requiresAcknowledgement,
  total,
  acknowledged,
  opened,
  rows,
  canRemind,
  lastReminder,
}: {
  announcementId: string;
  version: number;
  requiresAcknowledgement: boolean;
  total: number;
  acknowledged: number;
  opened: number;
  rows: RecipientTrackingRow[];
  canRemind: boolean;
  lastReminder: string | null;
}) {
  const [state, action, pending] = useKeepValuesFormAction(remindAnnouncement, idle, { resetOnSuccess: true });
  const confirmSubmit = useConfirmSubmit();
  useResult(state);
  const pendingRows = rows.filter((r) => !r.acknowledged);
  const pct = total > 0 ? Math.round(((requiresAcknowledgement ? acknowledged : opened) / total) * 100) : 0;

  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-xs" aria-labelledby="ack-heading" data-testid="ack-tracking">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="ack-heading" className="font-heading text-base font-semibold">
          Version {version} · {requiresAcknowledgement ? "acknowledgements" : "reach"}
        </h2>
        <a
          href={`/announcements/${announcementId}/export`}
          className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
          data-testid="ack-export"
        >
          <Download className="size-3.5" aria-hidden />
          Export
        </a>
      </div>
      <div className="mt-3 flex items-end gap-2">
        <p className="font-heading text-3xl font-semibold tabular-nums" data-testid="ack-progress">
          {requiresAcknowledgement ? acknowledged : opened}
          <span className="text-base font-normal text-muted-foreground"> / {total}</span>
        </p>
        <Badge variant={pct >= 75 ? "success" : pct >= 40 ? "warning" : "secondary"} className="ml-auto mb-1.5">
          {pct}%
        </Badge>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={requiresAcknowledgement ? "Acknowledged" : "Opened"}
      >
        <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{opened} opened · Board members excluded</p>

      {requiresAcknowledgement ? (
        <>
          <div className="my-4 border-t border-border" />
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Not yet acknowledged · {pendingRows.length}
          </p>
          {pendingRows.length === 0 ? (
            <p className="mt-2 text-sm text-success">Everyone has acknowledged.</p>
          ) : (
            <ul className="mt-2 max-h-80 divide-y divide-border overflow-y-auto" data-testid="ack-pending-list">
              {pendingRows.map((r) => (
                <li key={r.userId} className="flex items-center gap-3 py-2">
                  <Avatar className="size-8" aria-hidden>
                    <AvatarFallback className="bg-tint text-xs font-semibold text-primary">{initials(r.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{r.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {r.department ? `${r.department} · ` : ""}
                      {r.acknowledgedVersion != null
                        ? `acknowledged version ${r.acknowledgedVersion}`
                        : r.opened
                          ? "opened, not acknowledged"
                          : "not opened"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {canRemind && pendingRows.length > 0 ? (
            <form
              
              className="mt-3"
              onSubmit={afterChecks(confirmSubmit.handler({
                title: `Send a reminder to ${pendingRows.length}?`,
                description: "Each person gets an in-app reminder, and an email if they have email on for announcements.",
                confirmLabel: "Send reminder",
              }), action)}
            >
              {confirmSubmit.dialog}
              <input type="hidden" name="announcementId" value={announcementId} />
              <Button type="submit" size="sm" variant="outline" disabled={pending} data-testid="send-reminder">
                <BellRing />
                {pending ? "Sending…" : `Send reminder to ${pendingRows.length}`}
              </Button>
              {lastReminder ? <p className="mt-1.5 text-xs text-muted-foreground">Last reminder {lastReminder}</p> : null}
            </form>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export function AnnouncementAttachments({
  announcementId,
  attachments,
  canEdit,
}: {
  announcementId: string | null;
  attachments: { id: string; fileName: string; mimeType: string; fileSize: number }[];
  canEdit: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useKeepValuesFormAction(uploadAnnouncementAttachment, idle, { resetOnSuccess: true });
  const [removeState, removeAction] = useKeepValuesFormAction(removeAnnouncementAttachment, idle, { resetOnSuccess: true });
  useResult(state, () => formRef.current?.reset());
  useResult(removeState);

  return (
    <div className="space-y-2" data-testid="announcement-attachments">
      {attachments.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {attachments.map((a) => (
            <li key={a.id} className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm">
              {a.mimeType === "application/pdf" ? <FileText className="size-4 text-muted-foreground" aria-hidden /> : <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
              <a
                href={`/announcements/${announcementId}/attachments/${a.id}`}
                className="max-w-56 truncate text-foreground underline-offset-4 hover:underline"
              >
                {a.fileName}
              </a>
              <span className="text-xs text-muted-foreground">{Math.max(1, Math.round(a.fileSize / 1024))} KB</span>
              {canEdit ? (
                <form onSubmit={removeAction}>
                  <input type="hidden" name="announcementId" value={announcementId ?? ""} />
                  <input type="hidden" name="attachmentId" value={a.id} />
                  <Button type="submit" variant="ghost" size="icon-xs" aria-label={`Remove ${a.fileName}`}>
                    <X />
                  </Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canEdit ? (
        announcementId ? (
          <form ref={formRef} onSubmit={action} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="announcementId" value={announcementId} />
            <input
              type="file"
              name="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              required
              aria-label="Attach a file"
              className="max-w-full text-sm file:mr-2 file:rounded-md file:border file:border-border file:bg-card file:px-2.5 file:py-1 file:text-sm"
            />
            <Button type="submit" size="sm" variant="outline" disabled={pending}>
              <Paperclip />
              {pending ? "Uploading…" : "Attach"}
            </Button>
            <p className="w-full text-xs text-muted-foreground">PDF or image, up to 5 MB, 5 files. Files are not virus-scanned yet.</p>
          </form>
        ) : (
          <p className="text-xs text-muted-foreground">Save the draft first to attach files.</p>
        )
      ) : null}
    </div>
  );
}

export function ArchiveAnnouncementButton({ announcementId }: { announcementId: string }) {
  const [state, action, pending] = useKeepValuesFormAction(archiveAnnouncement, idle, { resetOnSuccess: true });
  const confirmSubmit = useConfirmSubmit();
  useResult(state);
  return (
    <form
      
      onSubmit={afterChecks(confirmSubmit.handler({
        title: "Archive this announcement?",
        description: "Employees stop seeing it. Acknowledgements and versions are kept.",
        confirmLabel: "Archive",
        tone: "destructive",
      }), action)}
    >
      {confirmSubmit.dialog}
      <input type="hidden" name="announcementId" value={announcementId} />
      <Button type="submit" variant="outline" disabled={pending}>
        <Archive />
        Archive
      </Button>
    </form>
  );
}

/**
 * Delete permanently. Never-published drafts: a normal confirm. Published
 * (or archived after publishing): a dialog that spells out what is removed
 * and only enables Delete once the exact title is typed.
 */
export function DeleteAnnouncementButton({
  announcementId,
  title,
  wasPublished,
  acknowledgements,
}: {
  announcementId: string;
  title: string;
  wasPublished: boolean;
  acknowledgements?: number;
}) {
  const [state, action, pending] = useKeepValuesFormAction(deleteAnnouncement, idle, { resetOnSuccess: true });
  const confirmSubmit = useConfirmSubmit();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();
  useResult(state);

  if (!deletionAllowed) return null;
  if (!wasPublished) {
    return (
      <form
        
        onSubmit={afterChecks(confirmSubmit.handler({
          title: "Delete this draft?",
          description: "It has not been published, so nobody has seen it. This cannot be undone.",
          confirmLabel: "Delete draft",
          tone: "destructive",
        }), action)}
      >
        {confirmSubmit.dialog}
        <input type="hidden" name="announcementId" value={announcementId} />
        <Button type="submit" variant="outline" disabled={pending} data-testid="announcement-delete">
          <Trash2 />
          Delete
        </Button>
      </form>
    );
  }

  const matches = typed.trim() === title.trim();
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)} data-testid="announcement-delete">
        <Trash2 />
        Delete
      </Button>
      <Modal
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setTyped("");
        }}
        title="Delete this announcement permanently?"
        description="Use this for a mistake, a typo, or something that should no longer be announced. To hide it but keep the record, use Archive instead."
      >
        <form onSubmit={action} className="space-y-4">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Everyone stops seeing it straight away, and its notifications are removed.</li>
            <li>
              Its versions, attachments and acknowledgement record
              {typeof acknowledgements === "number" ? ` (${acknowledgements} acknowledged)` : ""} are deleted too.
            </li>
            <li>The audit log keeps a note of what was deleted, by whom and when, but not the text.</li>
            <li>This cannot be undone.</li>
          </ul>
          <input type="hidden" name="announcementId" value={announcementId} />
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">
              Type <span className="font-semibold text-foreground">{title}</span> to confirm
            </span>
            <Input
              name="confirmTitle"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              data-testid="announcement-delete-confirm"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={!matches || pending} data-testid="announcement-delete-submit">
              <Trash2 />
              {pending ? "Deleting…" : "Delete permanently"}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
