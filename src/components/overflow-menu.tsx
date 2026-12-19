"use client";

import Link from "@/src/components/app/link";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DeleteMenuHost } from "@/src/components/app/collection/delete-menu-item";

export type OverflowMenuItem = {
  key: string;
  label: string;
  /** Prefer for navigation from server-rendered lists. */
  href?: string;
  onSelect?: () => void;
  destructive?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
};

type OverflowMenuProps = {
  label: string;
  items: OverflowMenuItem[];
  testId?: string;
  /** Optional custom trigger; defaults to ⋮ icon button. */
  trigger?: ReactNode;
  /** Client items after `items` — put <DeleteMenuItem> here so Delete is last. */
  children?: ReactNode;
};

/**
 * Shared ⋮ overflow menu — square edges, ghost trigger.
 * Use `href` for navigation items; `onSelect` for in-place actions.
 * Mark irreversible actions with `destructive`. For deletes, pass a
 * <DeleteMenuItem> as a child: it opens the shared Delete window.
 */
export function OverflowMenu({
  label,
  items,
  testId,
  trigger,
  children,
}: OverflowMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  if (items.length === 0 && !children) return null;

  return (
    <DeleteMenuHost>
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-10 xl:size-8"
            aria-label={label}
            data-testid={testId}
            data-row-action
          />
        }
      >
        {trigger ?? (
          <span aria-hidden className="text-base leading-none">
            ⋮
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-36"
        data-testid={testId ? `${testId}-content` : undefined}
      >
        {items.map((item) => (
          <div key={item.key} className="contents">
            {item.separatorBefore ? <DropdownMenuSeparator /> : null}
            {item.href ? (
              <DropdownMenuItem
                variant={item.destructive ? "destructive" : "default"}
                disabled={item.disabled}
                nativeButton={false}
                render={<Link href={item.href} />}
                onClick={() => setMenuOpen(false)}
              >
                {item.label}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                variant={item.destructive ? "destructive" : "default"}
                disabled={item.disabled}
                onClick={() => {
                  item.onSelect?.();
                  setMenuOpen(false);
                }}
              >
                {item.label}
              </DropdownMenuItem>
            )}
          </div>
        ))}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
    </DeleteMenuHost>
  );
}
