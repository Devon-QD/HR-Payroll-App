"use client";

import type { ReactNode } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";

import { cn } from "@/lib/utils";
import { UI_ELEVATION } from "@/src/config/ui-elevation";

export type PopoverProps = {
  /** Trigger element (rendered via Base UI `render`). */
  trigger: React.ReactElement;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title?: ReactNode;
  side?: PopoverPrimitive.Positioner.Props["side"];
  align?: PopoverPrimitive.Positioner.Props["align"];
  sideOffset?: number;
  className?: string;
};

/**
 * Small anchored panel (filters, quick details). Escape and outside click
 * close it and focus returns to the trigger. Motion: --motion-menu (180ms).
 */
export function Popover({
  trigger,
  children,
  open,
  onOpenChange,
  title,
  side = "bottom",
  align = "start",
  sideOffset = 6,
  className,
}: PopoverProps) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger render={trigger} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner
          className="isolate z-50 outline-none"
          side={side}
          align={align}
          sideOffset={sideOffset}
        >
          <PopoverPrimitive.Popup
            data-slot="popover-content"
            className={cn(
              "max-w-[calc(100vw-1rem)] min-w-48 origin-(--transform-origin) bg-popover p-3 text-sm text-popover-foreground outline-none",
              "duration-menu ease-motion data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
              UI_ELEVATION.raised,
              className,
            )}
          >
            {title ? (
              <PopoverPrimitive.Title className="mb-2 text-sm font-semibold text-heading">
                {title}
              </PopoverPrimitive.Title>
            ) : null}
            {children}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export const PopoverClose = PopoverPrimitive.Close;
