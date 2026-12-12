"use client";

import { useState, type ReactNode } from "react";
import Link from "@/src/components/app/link";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  employeeFileInlineHref,
  employeeFilePreviewKind,
} from "@/src/modules/hr/lib/employee-file-preview";

export function EmployeeFileDocumentPreview({
  open,
  onOpenChange,
  title,
  subtitle,
  downloadHref,
  editHref,
  mimeType,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: ReactNode;
  downloadHref: string | null;
  editHref?: string | null;
  mimeType?: string | null;
}) {
  const previewHref = downloadHref ? employeeFileInlineHref(downloadHref) : null;
  const kind = employeeFilePreviewKind(mimeType);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-[calc(100%-2rem)] flex-col gap-3 overflow-hidden sm:max-w-4xl">
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>{title}</DialogTitle>
          {subtitle ? (
            <DialogDescription>{subtitle}</DialogDescription>
          ) : (
            <DialogDescription>Employee file document</DialogDescription>
          )}
        </DialogHeader>

        <div className="min-h-64 flex-1 overflow-auto rounded-lg border border-border/70 bg-muted/30">
          {previewHref && kind === "image" ? (
            // Authenticated, per-user file stream: next/image optimisation
            // would cache it server-side, so a plain <img> is intentional.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewHref}
              alt={title}
              className="mx-auto max-h-[65vh] w-auto max-w-full object-contain"
            />
          ) : null}
          {previewHref && (kind === "pdf" || kind === "unknown") ? (
            <iframe
              title={title}
              src={previewHref}
              className="h-[65vh] w-full border-0"
            />
          ) : null}
          {previewHref && kind === "unsupported" ? (
            <p className="p-6 text-sm text-muted-foreground">
              This file type cannot be previewed here. Download it to open.
            </p>
          ) : null}
          {!previewHref ? (
            <p className="p-6 text-sm text-muted-foreground">
              No file is attached to this record yet.
            </p>
          ) : null}
        </div>

        <DialogFooter className="shrink-0">
          {editHref ? (
            <Button nativeButton={false} variant="outline" render={<Link href={editHref} />}>
              Edit
            </Button>
          ) : null}
          {downloadHref ? (
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link href={downloadHref} />}
            >
              Download
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EmployeeFileDocumentRow({
  title,
  subtitle,
  badges,
  notes,
  downloadHref,
  editHref,
  mimeType,
  prominent = false,
  /** Optional version history / restore controls (Direction C). */
  versionHistory,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  badges?: ReactNode;
  notes?: ReactNode;
  downloadHref: string | null;
  editHref?: string | null;
  mimeType?: string | null;
  prominent?: boolean;
  versionHistory?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const titleText = typeof title === "string" ? title : "Document";

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-w-0 flex-1 text-left"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={
                prominent
                  ? "text-base font-semibold tracking-tight underline-offset-2 hover:underline"
                  : "text-sm font-medium tracking-tight underline-offset-2 hover:underline"
              }
            >
              {title}
            </span>
            {badges}
          </div>
          {subtitle ? (
            <div className="mt-1 text-sm text-muted-foreground">{subtitle}</div>
          ) : null}
        </button>
        <div className="flex shrink-0 items-center gap-3">
          {downloadHref ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="text-sm font-medium underline underline-offset-2"
            >
              View
            </button>
          ) : null}
          {editHref ? (
            <Link
              href={editHref}
              className="text-sm font-medium underline underline-offset-2"
            >
              Edit
            </Link>
          ) : null}
          {downloadHref ? (
            <Link
              href={downloadHref}
              className="text-sm font-medium underline underline-offset-2"
            >
              Download
            </Link>
          ) : null}
        </div>
      </div>
      {notes ? (
        <div className="mt-2 text-xs text-muted-foreground">{notes}</div>
      ) : null}
      {versionHistory}

      <EmployeeFileDocumentPreview
        open={open}
        onOpenChange={setOpen}
        title={titleText}
        subtitle={subtitle}
        downloadHref={downloadHref}
        editHref={editHref}
        mimeType={mimeType}
      />
    </>
  );
}
