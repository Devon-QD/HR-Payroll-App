import type { ReactNode } from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { UI_MOTION, UI_SURFACE } from "@/src/config/ui-typography";

type StickyEntityTab = {
  href: string;
  label: string;
  current?: boolean;
};

type StickyEntityContextProps = {
  /** Primary identity — run number, employee name, etc. Optional for tabs-only strips. */
  title?: string;
  /** Secondary line — period, employee #, status text. */
  meta?: ReactNode;
  badge?: ReactNode;
  /** Sibling view links (Overview / Paysheet / Payslips). */
  tabs?: StickyEntityTab[];
  /** Custom strip body (e.g. WorkspaceEntityTabs with More overflow). */
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

/**
 * Slim sticky strip under the app header so long detail pages keep entity
 * context and sibling-view navigation while scrolling.
 */
export function StickyEntityContext({
  title,
  meta,
  badge,
  tabs,
  children,
  actions,
  className,
}: StickyEntityContextProps) {
  const hasIdentity = Boolean(title || meta || badge);
  const hasTabs = Boolean(tabs && tabs.length > 0);

  return (
    <div
      data-slot="sticky-entity-context"
      className={cn(UI_SURFACE.stickyEntityContext, className)}
    >
      {children ? (
        children
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          {hasIdentity ? (
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {title ? (
                  <p className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
                    {title}
                  </p>
                ) : null}
                {badge}
              </div>
              {meta ? (
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {meta}
                </p>
              ) : null}
            </div>
          ) : null}

          {hasTabs ? (
            <nav
              aria-label="Section"
              className="flex flex-wrap items-center gap-1"
            >
              {tabs!.map((tab) => (
                <Link
                  key={tab.href}
                  href={tab.href}
                  scroll={false}
                  prefetch
                  aria-current={tab.current ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-10 items-center rounded-md px-2.5 py-2 text-sm font-medium touch-manipulation xl:min-h-0 xl:py-1.5 xl:text-xs",
                    UI_MOTION.control,
                    tab.current ? UI_MOTION.tabActive : UI_MOTION.tabIdle,
                  )}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
          ) : null}

          {actions ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {actions}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
