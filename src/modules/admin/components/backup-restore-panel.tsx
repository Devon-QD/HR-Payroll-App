"use client";

import { useActionState, useRef, useState } from "react";
import Link from "next/link";
import { History, PauseCircle, ShieldCheck, Upload } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";
import { requestRestore, resumeAfterRestore, type RestoreFormState } from "@/src/modules/admin/actions/backup-restore";
import { RESTORE_CHUNK_BYTES, RESTORE_UPLOAD_HEADER, restoreProgressLabel, type RestoreRunView } from "@/src/modules/admin/lib/backup-restore";
import { NO_BACKUP_HELPER_MESSAGE, toRestoreProgress } from "@/src/modules/admin/lib/restore-progress";
import { RestoreProgressDialog } from "@/src/modules/admin/components/restore-progress-dialog";
import type { ActiveOperationHold } from "@/src/modules/admin/services/operation-holds";
import { APP_TIME_ZONE } from "@/src/lib/today";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: RestoreFormState = { status: "idle", message: "" };

/** Toast from the action's own result: these forms disappear on success. */
function withToast(action: (previous: RestoreFormState, formData: FormData) => Promise<RestoreFormState>) {
  return async (previous: RestoreFormState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "success") toast.success(result.message);
    else if (result.status === "error") toast.error(result.message);
    return result;
  };
}

function when(iso: string) {
  const time = new Date(iso).toLocaleTimeString("en-TT", { hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE });
  return `${formatDisplayDate(iso)} ${time}`;
}

function size(bytes: number) {
  return bytes > 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

type Upload = { id: string; name: string; size: number };

async function uploadInPieces(file: File, onProgress: (sent: number) => void): Promise<Upload> {
  let id: string | null = null;
  let offset = 0;
  do {
    const piece = file.slice(offset, offset + RESTORE_CHUNK_BYTES);
    const query = new URLSearchParams({ offset: String(offset) });
    if (id) query.set("upload", id);
    const response = await fetch(`/settings/backups/restore/upload?${query}`, {
      method: "POST",
      headers: { [RESTORE_UPLOAD_HEADER]: "1", "Content-Type": "application/octet-stream" },
      body: piece,
    });
    const result = (await response.json().catch(() => null)) as { ok?: boolean; upload?: string; received?: number; message?: string } | null;
    if (!response.ok || !result?.ok || !result.upload || typeof result.received !== "number") {
      throw new Error(result?.message ?? "The upload stopped. Try again.");
    }
    id = result.upload;
    offset = result.received;
    onProgress(offset);
  } while (offset < file.size);
  return { id: id!, name: file.name, size: file.size };
}

/** Restore requests toast from their own result (the form disappears). */
export function useRestoreRequest(onSuccess: () => void) {
  return useActionState(
    withToast(async (previous: RestoreFormState, formData: FormData) => {
      const result = await requestRestore(previous, formData);
      if (result.status === "success") onSuccess();
      return result;
    }),
    idle,
  );
}

export function restoreInProgress(latestRun: RestoreRunView | null): boolean {
  return Boolean(latestRun && (latestRun.status === "REQUESTED" || latestRun.status === "RUNNING"));
}

/** The passphrase, confirmation and what happens next; shared by both ways to restore. */
export function RestoreConfirmFields({ organizationName, requesting, idPrefix = "restore" }: { organizationName: string; requesting: boolean; idPrefix?: string }) {
  return (
    <>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}Passphrase`} className="text-sm font-medium">
          Backup passphrase
        </label>
        <Input id={`${idPrefix}Passphrase`} name="passphrase" type="password" autoComplete="off" required />
        <p className="text-xs text-muted-foreground">The passphrase of the install that made the backup. For this server&apos;s backups, use Show passphrase under Saved backups. For a file from another install, use that install&apos;s passphrase.</p>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}Confirmation`} className="text-sm font-medium">
          Type <span className="font-semibold">{organizationName}</span> to confirm
        </label>
        <Input id={`${idPrefix}Confirmation`} name="confirmation" autoComplete="off" required />
      </div>
      <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
        <li>This <strong>replaces everything</strong> in the app with the backup&apos;s records and files.</li>
        <li>The server takes a backup of today&apos;s data first, so it can be brought back too.</li>
        <li>The app is unavailable for a few minutes while the backup is loaded.</li>
        <li>Everyone signs in again afterwards, with the accounts in the backup.</li>
        <li>Reminders and emails stay paused until you resume them here.</li>
      </ul>
      <Button type="submit" variant="destructive" disabled={requesting} data-testid="restore-submit">
        Replace all data with this backup
      </Button>
    </>
  );
}

/** Paused jobs/email after a restore, and the latest restore's progress. */
export function RestoreStatus({ latestRun, holds }: { latestRun: RestoreRunView | null; holds: ActiveOperationHold[] }) {
  const [, resume, resuming] = useKeepValuesFormAction(withToast(resumeAfterRestore), idle, { resetOnSuccess: true });
  const inProgress = restoreInProgress(latestRun);

  if (!holds.length && !latestRun) return null;
  return (
    <div className="space-y-3">
      {holds.length ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm text-warning-ink" data-testid="restore-holds">
          <PauseCircle className="size-4" aria-hidden />
          <span className="min-w-0 flex-1">
            {holds.some((h) => h.scope === "JOBS") && holds.some((h) => h.scope === "EMAIL")
              ? "Background jobs and email are paused"
              : holds.some((h) => h.scope === "JOBS")
                ? "Background jobs are paused"
                : "Email is paused"}{" "}
            since {when(holds[0]!.createdAt)}: {holds[0]!.reason} Check people, payroll and documents, then resume.
          </span>
          <form onSubmit={resume}>
            <Button type="submit" size="sm" disabled={resuming} data-testid="restore-resume">
              Resume jobs and email
            </Button>
          </form>
        </div>
      ) : null}

      {latestRun ? (
        <div className="space-y-1 rounded-lg border border-border p-3 text-sm" data-testid="restore-latest" role="status">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Last restore</span>
            <Badge variant={latestRun.status === "FAILED" ? "destructive" : latestRun.status === "OK" ? "secondary" : "outline"}>
              {latestRun.status === "OK" ? "Restored" : latestRun.status === "FAILED" ? "Not restored" : latestRun.status === "PARTIAL" ? "Restored, check" : "In progress"}
            </Badge>
            <span className="text-muted-foreground">Asked for {when(latestRun.requestedAt)}</span>
          </p>
          <p>{restoreProgressLabel(latestRun)}</p>
          {inProgress ? <RestoreProgressDialog key={latestRun.id} runId={latestRun.id} requestedAt={latestRun.requestedAt} initial={toRestoreProgress(latestRun)} /> : null}
        </div>
      ) : null}
    </div>
  );
}

export function RestoreVerifyPrompt({ verifyHref, what }: { verifyHref: string; what: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 p-3 text-sm" data-testid="restore-verify">
      <ShieldCheck className="size-4 text-muted-foreground" aria-hidden />
      <span>{what} needs a code from your authenticator app first.</span>
      <Link href={verifyHref} className={buttonVariants({ size: "sm", variant: "outline" })}>
        Verify it&apos;s you
      </Link>
    </div>
  );
}

/**
 * Restore from a file: a backup from another install, a USB drive or this
 * computer, uploaded in pieces. Backups saved on this server are restored
 * from the Saved backups list instead.
 */
export function BackupRestorePanel({
  available,
  helperReady,
  verifyHref,
  organizationName,
  inProgress,
  showStatus,
  latestRun,
  holds,
}: {
  available: boolean;
  /** Something on the server picks restores up; without it a request would wait forever. */
  helperReady: boolean;
  verifyHref: string | null;
  organizationName: string;
  inProgress: boolean;
  /** Show the restore status here (when there is no Saved backups list to show it). */
  showStatus: boolean;
  latestRun: RestoreRunView | null;
  holds: ActiveOperationHold[];
}) {
  const [upload, setUpload] = useState<Upload | null>(null);
  const [sent, setSent] = useState<{ bytes: number; total: number } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [, request, requesting] = useRestoreRequest(() => setUpload(null));

  async function choose(file: File | undefined) {
    setUpload(null);
    setUploadError(null);
    if (!file) return;
    if (!/\.tar\.gpg$/i.test(file.name)) {
      setUploadError("Choose a backup file named hr-payroll-….tar.gpg.");
      return;
    }
    setSent({ bytes: 0, total: file.size });
    try {
      setUpload(await uploadInPieces(file, (bytes) => setSent({ bytes, total: file.size })));
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "The upload stopped. Try again.");
      if (fileInput.current) fileInput.current.value = "";
    } finally {
      setSent(null);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-testid="backup-restore">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-heading">
          <History className="size-4 text-muted-foreground" aria-hidden />
          Restore from a file
        </h2>
        <p className="text-sm text-muted-foreground">
          For a backup file that isn&apos;t in the list above: one from another install, a USB drive or this computer. It replaces everything in the app with the backup&apos;s data.
        </p>
      </div>

      {showStatus ? <RestoreStatus latestRun={latestRun} holds={holds} /> : null}

      {!available ? (
        <p className="text-sm text-muted-foreground" data-testid="restore-unavailable">
          Restoring from a file isn&apos;t set up on this install yet (the server&apos;s restore folder isn&apos;t connected to the app).
        </p>
      ) : inProgress ? null : !helperReady ? (
        <p className="rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm text-warning-ink" data-testid="restore-no-helper">
          {NO_BACKUP_HELPER_MESSAGE}
        </p>
      ) : verifyHref ? (
        <RestoreVerifyPrompt verifyHref={verifyHref} what="Restoring a backup" />
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="restoreFile" className="text-sm font-medium">
              Backup file
            </label>
            <Input
              ref={fileInput}
              id="restoreFile"
              type="file"
              accept=".gpg"
              disabled={Boolean(sent)}
              onChange={(event) => void choose(event.target.files?.[0])}
              data-testid="restore-file"
            />
            {sent ? (
              <div className="space-y-1" role="status" data-testid="restore-uploading">
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round((sent.bytes / Math.max(1, sent.total)) * 100)}%` }} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Uploading {size(sent.bytes)} of {size(sent.total)}…
                </p>
              </div>
            ) : null}
            {upload ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="restore-uploaded">
                <Upload className="size-3.5" aria-hidden />
                {upload.name} uploaded ({size(upload.size)}).
              </p>
            ) : null}
            {uploadError ? <p className="text-xs text-destructive">{uploadError}</p> : null}
          </div>

          {upload ? (
            <form action={request} className="space-y-4" data-testid="restore-form">
              <input type="hidden" name="upload" value={upload.id} />
              <input type="hidden" name="size" value={upload.size} />
              <RestoreConfirmFields organizationName={organizationName} requesting={requesting} />
            </form>
          ) : null}
        </div>
      )}
    </section>
  );
}
