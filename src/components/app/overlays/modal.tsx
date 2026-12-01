"use client";

import type { ReactNode } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * Shared overlay behaviour (Modal, Drawer, ConfirmDialog) comes from the
 * Base UI dialog: focus is trapped inside and restored to the trigger on
 * close, Escape closes, and page scroll is locked while open.
 * Motion uses the modal tokens (220ms in / 180ms out, 0 under reduced motion).
 */
export const MODAL_MOTION =
  "data-open:duration-modal-in data-closed:duration-modal-out ease-motion";

const SIZE_CLASS = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-lg",
  lg: "sm:max-w-3xl",
} as const;

export type ModalSize = keyof typeof SIZE_CLASS;

export type ModalProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Optional trigger element (rendered via Base UI `render`). */
  trigger?: React.ReactElement;
  title: ReactNode;
  description?: ReactNode;
  size?: ModalSize;
  /** Sticky action row (buttons). */
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  /** Hide the corner close button (e.g. when a footer Cancel exists). */
  showCloseButton?: boolean;
  /** Prevent outside-click dismissal (Escape still closes). */
  dismissible?: boolean;
};

export function Modal({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  size = "md",
  footer,
  children,
  className,
  showCloseButton = true,
  dismissible = true,
}: ModalProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      disablePointerDismissal={!dismissible}
    >
      {trigger ? <DialogTrigger render={trigger} /> : null}
      <DialogContent
        showCloseButton={showCloseButton}
        className={cn(SIZE_CLASS[size], MODAL_MOTION, className)}
      >
        <DialogHeader className={showCloseButton ? "pr-8" : undefined}>
          <DialogTitle className="text-heading">{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        {children}
        {footer ? <DialogFooter>{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}
