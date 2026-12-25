"use client";

import type { ReactNode } from "react";
import { Dialog as DrawerPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const WIDTH_CLASS = {
  md: "sm:w-[520px]",
  lg: "sm:w-[720px]",
} as const;

export type DrawerProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactElement;
  title: ReactNode;
  description?: ReactNode;
  /** Leading visual in the header (avatar, icon badge). */
  leading?: ReactNode;
  /** Stays under the header while the content scrolls, e.g. a progress bar. */
  subheader?: ReactNode;
  /** Sticky footer actions. */
  footer?: ReactNode;
  children?: ReactNode;
  width?: keyof typeof WIDTH_CLASS;
  className?: string;
  /** Prevent outside-click dismissal (Escape still closes). */
  dismissible?: boolean;
};

/**
 * Frosted side drawer (mock-up "People list + preview"): record previews and
 * forms that keep the list underneath. Frost is used only on overlays.
 * Full-screen on phones. Focus trap / restore, Escape and scroll lock come
 * from the Base UI dialog; motion uses --motion-drawer (250ms, 0 reduced).
 */
export function Drawer({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  leading,
  subheader,
  footer,
  children,
  width = "md",
  className,
  dismissible = true,
}: DrawerProps) {
  return (
    <DrawerPrimitive.Root
      open={open}
      onOpenChange={onOpenChange}
      disablePointerDismissal={!dismissible}
    >
      {trigger ? <DrawerPrimitive.Trigger render={trigger} /> : null}
      <DrawerPrimitive.Portal data-slot="drawer-portal">
        <DrawerPrimitive.Backdrop
          data-slot="drawer-overlay"
          className="fixed inset-0 z-50 bg-[var(--scrim)] transition-opacity duration-drawer ease-motion data-ending-style:opacity-0 data-starting-style:opacity-0"
        />
        <DrawerPrimitive.Popup
          data-slot="drawer-content"
          className={cn(
            "fixed inset-y-0 right-0 z-50 flex w-full max-w-full flex-col text-sm text-foreground outline-none",
            "nx-acrylic border-l border-[var(--acrylic-border)] shadow-overlay",
            "transition-[transform,opacity] duration-drawer ease-motion data-ending-style:translate-x-8 data-ending-style:opacity-0 data-starting-style:translate-x-8 data-starting-style:opacity-0",
            WIDTH_CLASS[width],
            className,
          )}
        >
          <div className="flex items-start gap-3 border-b border-border px-5 py-4">
            {leading}
            <div className="min-w-0 flex-1 space-y-0.5">
              <DrawerPrimitive.Title className="text-[1.0625rem] font-semibold text-heading">
                {title}
              </DrawerPrimitive.Title>
              {description ? (
                <DrawerPrimitive.Description className="text-sm text-muted-foreground">
                  {description}
                </DrawerPrimitive.Description>
              ) : null}
            </div>
            <DrawerPrimitive.Close
              render={
                <Button variant="ghost" size="icon" className="-mr-2 size-10 sm:size-8" />
              }
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </DrawerPrimitive.Close>
          </div>
          {subheader}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? (
            <div className="flex flex-wrap justify-end gap-2 border-t border-border bg-card/60 px-5 py-3.5">
              {footer}
            </div>
          ) : null}
        </DrawerPrimitive.Popup>
      </DrawerPrimitive.Portal>
    </DrawerPrimitive.Root>
  );
}

export const DrawerClose = DrawerPrimitive.Close;
