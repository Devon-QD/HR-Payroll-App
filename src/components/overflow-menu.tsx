"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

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
};

/**
 * Shared ⋮ overflow menu — square edges, ghost trigger.
 * Use `href` for navigation items; `onSelect` for in-place actions.
 * Mark irreversible actions with `destructive`.
 */
export function OverflowMenu({
  label,
  items,
  testId,
  trigger,
}: OverflowMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  if (items.length === 0) return null;

  return (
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
        className="min-w-36 rounded-none"
        data-testid={testId ? `${testId}-content` : undefined}
      >
        {items.map((item) => (
          <div key={item.key} className="contents">
            {item.separatorBefore ? <DropdownMenuSeparator /> : null}
            {item.href ? (
              <DropdownMenuItem
                variant={item.destructive ? "destructive" : "default"}
                className="rounded-none"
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
                className="rounded-none"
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
