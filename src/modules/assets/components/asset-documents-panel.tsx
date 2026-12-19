"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useActionState, useEffect } from "react";
import { Download, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate } from "@/src/lib/format";
import {
  deleteAssetDocument,
  uploadAssetDocument,
  type AssetDocumentFormState,
} from "@/src/modules/assets/actions/manage-asset-documents";
import type { AssetDocumentRow } from "@/src/modules/assets/data/get-asset-documents";
import {
  ASSET_DOCUMENT_KINDS,
  labelAssetEnum,
} from "@/src/modules/assets/lib/asset-enums";

const idle: AssetDocumentFormState = { status: "idle", message: "" };

function formatFileSize(bytes: number | null): string | null {
  if (bytes == null || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AssetDocumentsPanel({
  assetId,
  documents,
  canManage,
}: {
  assetId: string;
  documents: AssetDocumentRow[];
  canManage: boolean;
}) {
  const [uploadState, uploadAction, uploadPending] = useActionState(
    uploadAssetDocument,
    idle,
  );
  const [deleteState, deleteAction, deletePending] = useActionState(
    deleteAssetDocument,
    idle,
  );
  const confirmDelete = useConfirmSubmit();
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();

  useEffect(() => {
    if (uploadState.status === "success") toast.success(uploadState.message);
    if (uploadState.status === "error" && uploadState.message) {
      toast.error(uploadState.message);
    }
  }, [uploadState]);

  useEffect(() => {
    if (deleteState.status === "success") toast.success(deleteState.message);
    if (deleteState.status === "error" && deleteState.message) {
      toast.error(deleteState.message);
    }
  }, [deleteState]);

  return (
    <div className="space-y-8">
      {confirmDelete.dialog}
      <section className="space-y-4">
        <SectionHeading>Documents</SectionHeading>
        <p className="text-sm text-muted-foreground">
          Receipts, photos, handover forms, and other files linked to this
          asset.
        </p>

        {documents.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border/70 px-4 py-6 text-sm text-muted-foreground">
            No documents yet.
          </p>
        ) : (
          <ul className="divide-y divide-border/70 rounded-lg border border-border/70">
            {documents.map((doc) => {
              const uploader = doc.uploadedBy
                ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}`.trim()
                : null;
              return (
                <li
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-sm font-medium">
                      {doc.storedFile.fileName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatFileSize(doc.storedFile.fileSize) ?? "Size not recorded"}
                      {" · "}
                      {formatDisplayDate(doc.createdAt.slice(0, 10))}
                      {" · "}
                      {labelAssetEnum(doc.kind)}
                      {uploader ? ` · ${uploader}` : null}
                      {doc.notes ? ` · ${doc.notes}` : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      nativeButton={false}
                      variant="outline"
                      size="sm"
                      render={
                        <a
                          href={`/assets/${assetId}/documents/${doc.id}/file`}
                        />
                      }
                    >
                      <Download />
                      Download
                    </Button>
                    {canManage && deletionAllowed ? (
                      <form
                        action={deleteAction}
                        onSubmit={confirmDelete.handler({
                          title: `Delete the document “${doc.storedFile.fileName}”?`,
                          description: "This can't be undone.",
                          confirmLabel: "Delete document",
                          tone: "destructive",
                        })}
                      >
                        <input
                          type="hidden"
                          name="documentId"
                          value={doc.id}
                        />
                        <Button
                          type="submit"
                          variant="ghost"
                          size="sm"
                          disabled={deletePending}
                          aria-label={`Delete ${doc.storedFile.fileName}`}
                        >
                          <Trash2 />
                        </Button>
                      </form>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {canManage ? (
        <section className="space-y-4">
          <SectionHeading>Upload</SectionHeading>
          <form
            action={uploadAction}
            className="flex flex-col gap-4 rounded-lg border border-border/70 p-4 sm:flex-row sm:flex-wrap sm:items-end"
          >
            <input type="hidden" name="assetId" value={assetId} />
            <div className="min-w-[10rem]">
              <label
                htmlFor="asset-document-kind"
                className="text-xs text-muted-foreground"
              >
                Kind
              </label>
              <select
                id="asset-document-kind"
                name="kind"
                defaultValue="OTHER"
                className="mt-1 flex h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm font-medium outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                {ASSET_DOCUMENT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {labelAssetEnum(kind)}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[12rem] flex-1">
              <label
                htmlFor="asset-document-file"
                className="text-xs text-muted-foreground"
              >
                File
              </label>
              <Input
                id="asset-document-file"
                name="document"
                type="file"
                accept=".pdf,.doc,.docx,image/*"
                className="mt-1"
                required
              />
            </div>
            <div className="min-w-[12rem] flex-1">
              <label
                htmlFor="asset-document-notes"
                className="text-xs text-muted-foreground"
              >
                Notes (optional)
              </label>
              <Input
                id="asset-document-notes"
                name="notes"
                className="mt-1"
                maxLength={500}
              />
            </div>
            <Button type="submit" disabled={uploadPending}>
              <Upload />
              {uploadPending ? "Uploading…" : "Upload"}
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">
            PDF, Word, or image · max 15 MB.
          </p>
        </section>
      ) : null}
    </div>
  );
}
