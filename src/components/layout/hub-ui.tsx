import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { ArrowRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import "@/components/ui/nx-icon-badge.css";
import { cn } from "@/lib/utils";
import { UI_ELEVATION } from "@/src/config/ui-elevation";
import { UI_MOTION, UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import { SectionHeading } from "@/src/components/ui/section-heading";

/**
 * Shared hub / directory chrome — keep Dashboard, Payroll, People, Contracts,
 * Reports, and Assets visually consistent.
 */

export function HubAttentionStrip({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-none border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning-foreground dark:text-warning",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function HubMetricTile({
  href,
  label,
  value,
  hint,
  icon: Icon,
  emphasize = false,
  tone = "default",
  active = false,
  scroll = true,
  density = "default",
}: {
  href?: string;
  label: string;
  value: number | string | ReactNode;
  hint?: string;
  icon?: LucideIcon;
  /** Tint when the count needs attention (amber). Prefer `tone` for semantics. */
  emphasize?: boolean;
  /** Soft semantic wash for the icon (and figure when scalar). */
  tone?: "default" | "success" | "warning" | "danger" | "info" | "neutral";
  /** Selected filter state (e.g. contract monitoring). */
  active?: boolean;
  scroll?: boolean;
  /**
   * `compact` — denser padding + `moneyValue` figure (dashboard KPI row).
   * Default keeps hub/detail hero scale.
   */
  density?: "default" | "compact";
}) {
  const compact = density === "compact";
  const numericHot =
    emphasize &&
    typeof value === "number" &&
    value > 0;
  const isScalar =
    typeof value === "number" || typeof value === "string";

  const resolvedTone = numericHot ? "warning" : tone;
  const valueToneClass =
    resolvedTone === "success"
      ? "text-success"
      : resolvedTone === "warning"
        ? "text-warning-foreground dark:text-warning"
        : resolvedTone === "danger"
          ? "text-destructive"
          : null;

  const longText =
    typeof value === "string" && value.trim().length > 18;

  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className={cn(UI_TYPOGRAPHY.metaLabel, "leading-snug")}>{label}</p>
          {isScalar ? (
            <p
              className={cn(
                compact ? "mt-1" : "mt-2",
                "max-w-full min-w-0 wrap-break-word",
                longText
                  ? "text-base font-semibold leading-snug text-foreground"
                  : cn(
                      "tabular-nums tracking-tight",
                      compact
                        ? UI_TYPOGRAPHY.moneyValue
                        : UI_TYPOGRAPHY.moneyHero,
                    ),
                valueToneClass,
              )}
            >
              {value}
            </p>
          ) : (
            <div className={cn(compact ? "mt-1" : "mt-2", "min-w-0 wrap-break-word")}>
              {value}
            </div>
          )}
        </div>
        {Icon ? (
          <span
            className={cn(
              "nx-icon-badge",
              compact ? "size-8" : "size-9",
            )}
            data-tone={resolvedTone}
          >
            <Icon className="size-4" aria-hidden />
          </span>
        ) : null}
      </div>
      {hint ? (
        <p
          className={cn(
            "text-xs text-muted-foreground",
            compact ? "mt-1.5" : "mt-3",
          )}
        >
          {hint}
        </p>
      ) : null}
    </>
  );

  const className = cn(
    "flex h-full min-w-0 flex-col rounded-none",
    compact ? "min-h-24 p-3" : "min-h-28 p-4",
    UI_ELEVATION.surface,
    href
      ? cn(
          UI_MOTION.interactive,
          "transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          active ? "bg-muted/40" : "hover:bg-muted/20",
        )
      : null,
  );

  if (href) {
    return (
      <Link
        href={href}
        scroll={scroll}
        aria-current={active ? "page" : undefined}
        className={className}
      >
        {body}
      </Link>
    );
  }

  return <div className={className}>{body}</div>;
}

/** In-page jump links for long hub / setup scrolls. */
export function HubSectionNav({
  items,
  className,
}: {
  items: Array<{ href: string; label: string }>;
  className?: string;
}) {
  return (
    <nav
      aria-label="On this page"
      className={cn(
        "sticky top-14 z-10 -mx-4 mb-6 border-b border-border/50 bg-background/90 px-4 py-2 backdrop-blur supports-backdrop-filter:bg-background/75 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8",
        className,
      )}
    >
      <ul className="flex flex-wrap gap-1">
        {items.map((item) => (
          <li key={item.href}>
            <a
              href={item.href}
              className={cn(
                "inline-flex min-h-10 items-center rounded-none px-2.5 py-2 text-sm font-medium xl:min-h-0 xl:py-1.5 xl:text-xs",
                UI_MOTION.control,
                UI_MOTION.tabIdle,
              )}
            >
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function HubMetricGrid({
  children,
  columns = 4,
  className,
}: {
  children: ReactNode;
  columns?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  className?: string;
}) {
  const cols =
    columns === 1
      ? "sm:grid-cols-1"
      : columns === 2
        ? "sm:grid-cols-2"
        : columns === 3
          ? "sm:grid-cols-2 lg:grid-cols-3"
          : columns === 5
            ? "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
            : columns === 6
              ? "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
              : columns === 7
                ? "sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7"
                : columns === 8
                  ? "sm:grid-cols-2 lg:grid-cols-4"
                  : "sm:grid-cols-2 lg:grid-cols-4";

  return (
    <section className={cn("grid auto-rows-fr items-stretch gap-3", cols, className)}>
      {children}
    </section>
  );
}

export function HubEmptyState({
  message,
  action,
  className,
}: {
  message: string;
  /** Primary CTA under the empty copy (Button / Link). */
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-none border border-dashed border-border/80 px-4 py-8 text-center",
        className,
      )}
    >
      <p className="text-sm text-muted-foreground">{message}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function HubPanel({
  children,
  className,
  ...props
}: {
  children: ReactNode;
  className?: string;
} & Omit<ComponentPropsWithoutRef<"section">, "children" | "className">) {
  return (
    <section
      className={cn("rounded-none p-4", UI_ELEVATION.surface, className)}
      {...props}
    >
      {children}
    </section>
  );
}

export function HubQueuePanel({
  title,
  icon,
  href,
  linkLabel,
  count,
  children,
  empty,
}: {
  title: string;
  icon?: LucideIcon;
  href: string;
  linkLabel: string;
  count: number;
  children: ReactNode;
  empty: string;
}) {
  return (
    <HubPanel className="flex h-full flex-col">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <SectionHeading icon={icon}>{title}</SectionHeading>
          {count > 0 ? <Badge variant="warning">{count}</Badge> : null}
        </div>
        <Button
          nativeButton={false}
          variant="ghost"
          size="sm"
          className="shrink-0"
          render={<Link href={href} />}
        >
          {linkLabel}
          <ArrowRight />
        </Button>
      </div>
      {count === 0 ? <HubEmptyState message={empty} /> : children}
    </HubPanel>
  );
}

/** Caps a queue list to ~3 rows; overflow scrolls inside the card. */
export function HubQueueScroll({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        // ~3 dense rows (py-3 + name + meta); rest scrolls inside the card.
        "max-h-[12.75rem] overflow-y-auto overscroll-contain pr-1",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function HubShortcutLink({
  href,
  label,
  description,
  icon: Icon,
}: {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group flex items-start gap-3 rounded-none p-3.5",
        UI_ELEVATION.surface,
        UI_MOTION.interactive,
        "hover:bg-muted/20",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <span className="nx-icon-badge size-9" data-tone="default">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {description}
        </span>
      </span>
      <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
    </Link>
  );
}

export function HubShortcutGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {children}
    </div>
  );
}

/**
 * Tappable directory card for phone and tablet. Pair with `DirectoryDesktopOnly`
 * so wide tables start at the lg breakpoint.
 */
export function DirectoryListCard({
  href,
  title,
  subtitle,
  meta,
  badges,
  trailing,
}: {
  href: string;
  title: ReactNode;
  subtitle?: ReactNode;
  meta?: ReactNode;
  badges?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "flex items-start gap-3 rounded-none p-4",
        UI_ELEVATION.surface,
        UI_MOTION.interactive,
        "hover:bg-muted/20",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "min-h-14 touch-manipulation",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{title}</span>
          {badges}
        </span>
        {subtitle ? (
          <span className="mt-1 block text-xs text-muted-foreground">
            {subtitle}
          </span>
        ) : null}
        {meta ? (
          <span className="mt-1.5 block text-xs text-muted-foreground">
            {meta}
          </span>
        ) : null}
      </span>
      {trailing ? (
        <span className="shrink-0 self-center">{trailing}</span>
      ) : (
        <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      )}
    </Link>
  );
}

export function DirectoryMobileList({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 lg:hidden", className)}>
      {children}
    </div>
  );
}

export function DirectoryDesktopOnly({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("hidden lg:block", className)}>{children}</div>;
}

/** Column count that keeps a tile row whole (5 tiles → 5, not 4 + 1). */
export function hubMetricColumns(
  count: number,
): 1 | 2 | 3 | 4 | 5 | 6 {
  if (count <= 1) return 1;
  if (count >= 6) return 6;
  return count as 2 | 3 | 4 | 5;
}
