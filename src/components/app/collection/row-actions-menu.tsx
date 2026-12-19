"use client";

import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { MoreHorizontal } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Hint } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { DeleteMenuHost } from "@/src/components/app/collection/delete-menu-item";

export type RowAction = {
  key: string;
  label: string;
  href: string;
  /** Opens in a new tab (exports, print views). */
  external?: boolean;
  destructive?: boolean;
  /** Draw a separator above this item. */
  separated?: boolean;
};

/**
 * Per-row "…" menu. Items are links so it works from server components.
 * Put a <DeleteMenuItem> or <RemoveRecordMenuItem> in `children`: it goes
 * last, in red, below a divider (the one delete pattern, v0.215.0).
 */
export function RowActionsMenu({
  actions,
  label,
  className,
  children,
}: {
  actions: RowAction[];
  label: string;
  className?: string;
  /** Client items after the links — Delete goes here, last. */
  children?: ReactNode;
}) {
  if (actions.length === 0 && !children) return null;

  return (
    <DeleteMenuHost>
    <DropdownMenu>
      <Hint label={label}>
        <DropdownMenuTrigger
          className={cn(
            "inline-flex size-8 items-center justify-center rounded-none text-muted-foreground transition-colors duration-hover hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none",
            className,
          )}
          aria-label={label}
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        {actions.map((action) => (
          <Fragment key={action.key}>
            {action.separated ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem
              variant={action.destructive ? "destructive" : "default"}
              render={
                action.external ? (
                  <a href={action.href} target="_blank" rel="noreferrer" />
                ) : (
                  <Link href={action.href} />
                )
              }
            >
              {action.label}
            </DropdownMenuItem>
          </Fragment>
        ))}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
    </DeleteMenuHost>
  );
}
