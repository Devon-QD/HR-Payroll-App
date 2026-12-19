"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileText, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldError } from "@/src/components/ui/field";
import { formatDisplayDate } from "@/src/lib/format";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { RemoveInErrorDialog } from "@/src/components/app/overlays/remove-in-error-dialog";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { removePositionJobDescription, uploadPositionJobDescription, type JobDescriptionUploadState } from "@/src/modules/hr/actions/upload-position-job-description";
import type { JobDescriptionFileView } from "@/src/modules/hr/data/get-position-job-description-files";
import { JOB_DESCRIPTION_FILE_ACCEPT } from "@/src/modules/hr/lib/job-description-file-rules";

const idle: JobDescriptionUploadState = { status: "idle", message: "" };

function size(bytes: number | null): string {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Open link for a job description file (PDFs open in the browser). */
export function JobDescriptionFileLink({ file, label }: { file: JobDescriptionFileView; label?: string }) {
  const href = file.kind === "PDF" ? `${file.href}?inline=1` : file.href;
  return (
    <a href={href} target={file.kind === "PDF" ? "_blank" : undefined} rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline" data-testid="job-description-file-link">
      {file.kind === "PDF" ? <FileText className="size-4" /> : <Download className="size-4" />}
      {label ?? file.fileName}
    </a>
  );
}

export function JobDescriptionUploadForm({ positionId, compact = false }: { positionId: string; compact?: boolean }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(uploadPositionJobDescription, idle, { resetOnSuccess: true });
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state, router]);
  return (
    <form onSubmit={onSubmit} className="space-y-2" data-testid="job-description-upload-form">
      <input type="hidden" name="positionId" value={positionId} />
      <div className={compact ? "space-y-2" : "grid gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] sm:items-end"}>
        <label className="block text-xs font-medium text-muted-foreground">
          File (PDF or Word, up to 15 MB)
          <Input type="file" name="file" accept={JOB_DESCRIPTION_FILE_ACCEPT} required className="mt-1 h-9" aria-label="Job description file" />
        </label>
        <label className="block text-xs font-medium text-muted-foreground">
          Note (optional)
          <Input name="note" maxLength={500} placeholder="e.g. Revised after restructure" className="mt-1 h-9" />
        </label>
        <Button type="submit" size="sm" disabled={pending}>
          <Upload />
          {pending ? "Uploading…" : "Upload"}
        </Button>
      </div>
      {state.fieldErrors?.file ? <FieldError>{state.fieldErrors.file}</FieldError> : null}
      <p className="text-xs text-muted-foreground">Files are checked for viruses. The new file becomes the current version; earlier ones are kept.</p>
    </form>
  );
}

/** Remove a version uploaded in error, with a reason (HR, when deleting is allowed). */
function RemoveJobDescriptionButton({ file, earlierCount }: { file: JobDescriptionFileView; earlierCount: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Remove version ${file.versionNumber}`}>
        <Trash2 />
        Remove
      </Button>
      <RemoveInErrorDialog
        open={open}
        onOpenChange={setOpen}
        title={`Remove version ${file.versionNumber}?`}
        description={
          file.isCurrent
            ? earlierCount > 0
              ? `${file.fileName} is deleted. The version before it becomes current again.`
              : `${file.fileName} is deleted. The position will have no job description until a new one is uploaded.`
            : `${file.fileName} is deleted from the earlier versions.`
        }
        onRemove={async (reason) => {
          const result = await removePositionJobDescription({ fileId: file.id, reason });
          if (result.ok) {
            toast.success(result.message);
            router.refresh();
          }
          return result;
        }}
      />
    </>
  );
}

/** Position page: the current job description, earlier versions and (HR) upload. */
export function JobDescriptionFilesPanel({ positionId, files, canManage }: { positionId: string; files: JobDescriptionFileView[]; canManage: boolean }) {
  const current = files.find((f) => f.isCurrent) ?? null;
  const earlier = files.filter((f) => !f.isCurrent);
  const deletionAllowed = useRecordDeletionAllowed();
  const canRemove = canManage && deletionAllowed;
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4" data-testid="job-description-panel" aria-labelledby="job-description-heading">
      <div className="flex items-center gap-2">
        <FileText className="size-4 text-muted-foreground" />
        <h2 id="job-description-heading" className="text-[0.9375rem] font-semibold text-heading">
          Job description
        </h2>
      </div>
      {current ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 p-3">
          <div className="min-w-0 space-y-1">
            <JobDescriptionFileLink file={current} />
            <p className="text-xs text-muted-foreground">
              Version {current.versionNumber} · {current.kind}
              {current.fileSize ? ` · ${size(current.fileSize)}` : ""} · uploaded {formatDisplayDate(current.uploadedAt)}
              {current.uploadedBy ? ` by ${current.uploadedBy}` : ""}
            </p>
            {current.note ? <p className="text-xs text-muted-foreground">{current.note}</p> : null}
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="success">Current</Badge>
            {canRemove ? <RemoveJobDescriptionButton file={current} earlierCount={earlier.length} /> : null}
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="job-description-none">
          No job description has been uploaded for this position yet.
        </p>
      )}
      {canManage ? <JobDescriptionUploadForm positionId={positionId} /> : null}
      {canManage && earlier.length > 0 ? (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Earlier versions</h3>
          <ul className="divide-y divide-border/70" data-testid="job-description-versions">
            {earlier.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <JobDescriptionFileLink file={f} label={`Version ${f.versionNumber} · ${f.fileName}`} />
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  {formatDisplayDate(f.uploadedAt)}
                  {f.uploadedBy ? ` · ${f.uploadedBy}` : ""}
                  {canRemove ? <RemoveJobDescriptionButton file={f} earlierCount={earlier.length - 1} /> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
