"use client";

import { useEffect, type ReactNode } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate } from "@/src/lib/format";
import {
  restoreEmploymentContractDocumentVersion,
  type ContractLifecycleState,
} from "@/src/modules/hr/actions/manage-employment-contract-lifecycle";
import type { AttachmentVersionActionState } from "@/src/modules/hr/actions/manage-employee-file-attachment-versions";
import type { StoredFileVersionEntry } from "@/src/modules/hr/lib/stored-file-version-chain";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

type VersionActionState =
  | ContractLifecycleState
  | AttachmentVersionActionState;

const idle: VersionActionState = { status: "idle", message: "" };

function formatBytes(size: number | null): string {
  if (size == null || size < 0) {
    return "—";
  }
  if (size < 1024) {
    return `${size} B`;
  }
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`;
  }
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

type RestoreAction = (
  previousState: VersionActionState,
  formData: FormData,
) => Promise<VersionActionState>;

export function StoredFileVersionHistory({
  versions,
  canManage,
  downloadHrefFor,
  restoreAction,
  restoreHiddenFields,
  title = "Document versions",
  description = "Prior uploads kept when a new file replaces the current one. Restore sets the current pointer; binaries are not deleted.",
  variant = "section",
}: {
  versions: StoredFileVersionEntry[];
  canManage: boolean;
  downloadHrefFor: (versionId: string) => string;
  restoreAction: RestoreAction;
  restoreHiddenFields?: ReactNode;
  title?: string;
  description?: string;
  /** `inline` fits under a document row without inventing a new page section. */
  variant?: "section" | "inline";
}) {
  const [restoreState, restoreFormAction, restorePending] = useKeepValuesFormAction(
    restoreAction,
    idle, { resetOnSuccess: true },
  );

  useEffect(() => {
    if (restoreState.status === "success") {
      toast.success(restoreState.message);
    } else if (restoreState.status === "error" && restoreState.message) {
      toast.error(restoreState.message);
    }
  }, [restoreState]);

  if (versions.length <= 1) {
    return null;
  }

  const list = (
    <ul
      className={
        variant === "inline"
          ? "mt-2 divide-y divide-border/60 rounded-md border border-border/70"
          : "divide-y divide-border/70"
      }
    >
      {[...versions].reverse().map((version) => {
        const downloadHref = downloadHrefFor(version.id);
        return (
          <li
            key={version.id}
            className={
              variant === "inline"
                ? "flex flex-wrap items-start justify-between gap-2 px-3 py-2"
                : "flex flex-wrap items-start justify-between gap-3 py-3"
            }
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p
                  className={
                    variant === "inline"
                      ? "text-xs font-medium"
                      : "text-sm font-medium"
                  }
                >
                  Version {version.versionNumber}
                </p>
                {version.isCurrent ? (
                  <Badge variant="secondary">Current</Badge>
                ) : null}
                {version.legalHold ? (
                  <Badge variant="outline">Legal hold</Badge>
                ) : null}
                {!version.downloadAvailable ? (
                  <Badge variant="outline">Archived</Badge>
                ) : null}
              </div>
              <p
                className={
                  variant === "inline"
                    ? "mt-0.5 text-xs text-muted-foreground"
                    : "mt-1 text-sm text-muted-foreground"
                }
              >
                {version.fileName}
                <span className="mx-1.5 text-muted-foreground/50">·</span>
                {formatBytes(version.fileSize)}
                <span className="mx-1.5 text-muted-foreground/50">·</span>
                {formatDisplayDate(version.uploadedAt.slice(0, 10), {
                  fallback: version.uploadedAt.slice(0, 10),
                })}
                {version.uploadedByName ? ` · ${version.uploadedByName}` : ""}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {version.downloadAvailable ? (
                <Button
                  nativeButton={false}
                  size="sm"
                  variant="outline"
                  render={<a href={downloadHref} />}
                >
                  Download
                </Button>
              ) : null}
              {canManage && !version.isCurrent && version.downloadAvailable ? (
                <form onSubmit={restoreFormAction}>
                  {restoreHiddenFields}
                  <input
                    type="hidden"
                    name="storedFileId"
                    value={version.id}
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="ghost"
                    disabled={restorePending}
                  >
                    {restorePending ? "Restoring…" : "Restore"}
                  </Button>
                </form>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );

  if (variant === "inline") {
    return (
      <div className="mt-2">
        <p className="text-xs font-medium text-muted-foreground">{title}</p>
        {list}
      </div>
    );
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card px-5 py-5 shadow-card">
      <div>
        <SectionHeading>{title}</SectionHeading>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {list}
    </section>
  );
}

/** Contract PDF version history — preserves existing call sites. */
export function ContractStoredFileVersionHistory({
  employeeId,
  contractId,
  versions,
  canManage,
}: {
  employeeId: string;
  contractId: string;
  versions: StoredFileVersionEntry[];
  canManage: boolean;
}) {
  return (
    <StoredFileVersionHistory
      versions={versions}
      canManage={canManage}
      downloadHrefFor={(versionId) =>
        `/people/employees/${employeeId}/contracts/${contractId}/document/versions/${versionId}`
      }
      restoreAction={restoreEmploymentContractDocumentVersion}
      restoreHiddenFields={
        <input type="hidden" name="contractId" value={contractId} />
      }
      title="Document versions"
      description="Prior filed contract PDFs kept when a new upload replaces the current file. Restore sets the contract's current pointer; binaries are not deleted."
    />
  );
}
