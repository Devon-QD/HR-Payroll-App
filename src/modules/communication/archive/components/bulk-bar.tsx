"use client";

import { useState, type ReactNode } from "react";
import { Archive, ArchiveRestore, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/src/components/app/overlays/confirm-dialog";

/**
 * The bar shown while picking several items in a list (Messages,
 * Notifications): Archive or Unarchive, and Delete behind a confirmation.
 */
export function BulkBar({
  count,
  total,
  archivedView,
  pending,
  onSelectAll,
  onCancel,
  onArchive,
  onDelete,
  deleteTitle,
  deleteDescription,
  className,
}: {
  count: number;
  total: number;
  /** In the Archived view the action is Unarchive. */
  archivedView: boolean;
  pending: boolean;
  onSelectAll: () => void;
  onCancel: () => void;
  onArchive: () => void;
  onDelete: () => void;
  deleteTitle: string;
  deleteDescription: ReactNode;
  className?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div
      className={cn("flex flex-wrap items-center gap-2 border-b border-border bg-tint/60 px-4 py-2", className)}
      role="toolbar"
      aria-label="Selected items"
      data-testid="bulk-bar"
    >
      <span className="text-sm font-medium tabular-nums" data-testid="bulk-count">
        {count} selected
      </span>
      {count < total ? (
        <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={onSelectAll} data-testid="bulk-select-all">
          Select all {total}
        </button>
      ) : null}
      <span className="ml-auto flex items-center gap-1.5">
        <Button type="button" size="sm" variant="outline" disabled={count === 0 || pending} onClick={onArchive} data-testid={archivedView ? "bulk-unarchive" : "bulk-archive"}>
          {archivedView ? <ArchiveRestore /> : <Archive />}
          {archivedView ? "Unarchive" : "Archive"}
        </Button>
        <Button type="button" size="sm" variant="outline" className="text-destructive" disabled={count === 0 || pending} onClick={() => setConfirming(true)} data-testid="bulk-delete">
          <Trash2 />
          Delete
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Stop selecting" onClick={onCancel} data-testid="bulk-cancel">
          <X />
        </Button>
      </span>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={deleteTitle}
        description={deleteDescription}
        confirmLabel="Delete"
        tone="destructive"
        pending={pending}
        onConfirm={() => {
          setConfirming(false);
          onDelete();
        }}
      />
    </div>
  );
}

/** The tick box drawn on a row while selecting (the whole row toggles it). */
export function RowCheck({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "mt-2 flex size-4 shrink-0 items-center justify-center rounded border",
        checked ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-card",
      )}
    >
      {checked ? (
        <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2.5 6.5l2.2 2.2L9.5 3.8" />
        </svg>
      ) : null}
    </span>
  );
}
