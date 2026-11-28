"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type CreateModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  /** Primary action label (e.g. "Create"). */
  confirmLabel?: string;
  /** Called when primary action is pressed. */
  onConfirm?: () => void;
  confirmDisabled?: boolean;
  /** When true, omit the default Cancel/Confirm footer (caller owns actions). */
  hideFooter?: boolean;
  className?: string;
};

/**
 * Shared create / form modal — square frosted dialog chrome.
 * Use on dashboard only when a create action exists; available app-wide.
 */
export function CreateModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel = "Create",
  onConfirm,
  confirmDisabled,
  hideFooter,
  className,
}: CreateModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={className ?? "sm:max-w-md"}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="grid gap-3">{children}</div>
        {hideFooter ? null : (
          <DialogFooter className="rounded-none gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={confirmDisabled}
              onClick={() => onConfirm?.()}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
