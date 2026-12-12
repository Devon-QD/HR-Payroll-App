"use client";

import type { ReactNode } from "react";
import Link from "@/src/components/app/link";
import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { StickyEntityContext } from "@/src/components/layout/sticky-entity-context";
import { UI_MOTION } from "@/src/config/ui-typography";

export type WorkspaceEntityTabLink = {
  id: string;
  href: string;
  label: string;
  current: boolean;
};

export type WorkspaceEntityMoreItem = {
  id: string;
  href: string;
  label: string;
  current?: boolean;
};

type WorkspaceEntityTabsProps = {
  tabs: WorkspaceEntityTabLink[];
  /** Secondary destinations (JD, appraisals, …) — More overflow. */
  moreItems?: WorkspaceEntityMoreItem[];
  ariaLabel: string;
  /**
   * A module's own top-level tabs that the docked application panel also
   * lists: hidden while that panel is on screen (shell.css).
   */
  shellDuplicate?: boolean;
  /** Sticky strip under the app header while scrolling long bodies. */
  sticky?: boolean;
  trailing?: ReactNode;
  className?: string;
};

/**
 * Shared entity / ESS workspace tab strip — underline tabs + optional More
 * overflow (frost DropdownMenu). Used by HR employee chrome and `/me`.
 */
export function WorkspaceEntityTabs({
  tabs,
  moreItems = [],
  ariaLabel,
  shellDuplicate = false,
  sticky = false,
  trailing,
  className,
}: WorkspaceEntityTabsProps) {
  const moreActive = moreItems.some((item) => item.current);
  const visibleMore = moreItems.filter((item) => item.href);

  const nav = (
    <nav
      aria-label={ariaLabel}
      data-shell-duplicate-nav={shellDuplicate ? "" : undefined}
      className={cn(
        "flex w-full flex-wrap items-center gap-1",
        !sticky && "border-b border-border/70 pb-3",
        className,
      )}
    >
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={tab.current ? "page" : undefined}
          className={cn(
            "inline-flex min-h-10 items-center rounded-md px-2.5 py-2 text-sm font-medium xl:min-h-0 xl:py-1.5",
            UI_MOTION.control,
            tab.current ? UI_MOTION.tabActive : UI_MOTION.tabIdle,
          )}
        >
          {tab.label}
        </Link>
      ))}

      {visibleMore.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="More sections"
                aria-current={moreActive ? "true" : undefined}
                className={cn(
                  "h-auto min-h-10 gap-1 rounded-md px-2.5 py-2 text-sm font-medium xl:min-h-0 xl:py-1.5",
                  UI_MOTION.control,
                  moreActive ? UI_MOTION.tabActive : UI_MOTION.tabIdle,
                )}
              />
            }
          >
            More
            <ChevronDown className="size-3.5 opacity-70" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44">
            {visibleMore.map((item) => (
              <DropdownMenuItem
                key={item.id}
                nativeButton={false}
                render={<Link href={item.href} />}
                className={cn(
                  "rounded-lg",
                  item.current && "bg-muted font-medium",
                )}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      {trailing}
    </nav>
  );

  if (!sticky) {
    return nav;
  }

  return <StickyEntityContext>{nav}</StickyEntityContext>;
}
