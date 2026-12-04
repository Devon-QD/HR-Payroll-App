import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { ArrowRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import "@/components/ui/nx-icon-badge.css";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/src/components/app/states/states";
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
        "rounded-xl border border-warning/30 bg-warning-bg px-4 py-3 text-sm text-warning-ink",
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
    resolvedTone === "warning"
        ? "text-warning-ink"
        : resolvedTone === "danger"
          ? "text-destructive"
          : null;

  const longText =
    typeof value === "string" && value.trim().length > 18;
  // Words ("November 2026") wrap between words and shrink on phones instead
  // of breaking mid-word in a narrow tile.
  const wordy = typeof value === "string" && /[A-Za-z]{3,}/.test(value);

  const body = (
    <>
      <div className="flex flex-col items-start gap-2 min-[480px]:flex-row min-[480px]:items-center min-[480px]:gap-3">
        {Icon ? (
          <span
            className={cn(
              "nx-icon-badge nx-icon-badge--chip",
              compact ? "size-9" : "size-10",
            )}
            data-tone={resolvedTone}
          >
            <Icon className={compact ? "size-4" : "size-[1.125rem]"} aria-hidden />
          </span>
        ) : null}
        <p className={cn(UI_TYPOGRAPHY.metaLabel, "min-w-0 flex-1 leading-snug")}>
          {label}
        </p>
      </div>
      {isScalar ? (
        <p
          className={cn(
            compact ? "mt-2.5" : "mt-3",
            "max-w-full min-w-0 max-[479px]:mt-auto max-[479px]:pt-3",
            wordy ? "break-normal" : "wrap-break-word",
            longText
              ? "text-base font-semibold leading-snug text-foreground"
              : cn(
                  "font-heading leading-none font-semibold tabular-nums tracking-[-0.02em] text-heading",
                  wordy
                    ? compact
                      ? "text-[1.25rem] min-[480px]:text-[1.625rem]"
                      : "text-[1.375rem] min-[480px]:text-[2rem]"
                    : compact
                      ? "text-[1.625rem]"
                      : "text-[2rem]",
                ),
            valueToneClass,
          )}
        >
          {value}
        </p>
      ) : (
        <div className={cn(compact ? "mt-2.5" : "mt-3", "min-w-0 wrap-break-word")}>
          {value}
        </div>
      )}
      {hint ? (
        <p
          className={cn(
            "text-[0.8125rem] text-muted-foreground",
            compact ? "mt-1.5" : "mt-2",
          )}
        >
          {hint}
        </p>
      ) : null}
    </>
  );

  const className = cn(
    "flex h-full min-w-0 flex-col",
    compact ? "min-h-28 px-4 py-4" : "min-h-32 px-5 py-[1.125rem]",
    UI_ELEVATION.surface,
    href
      ? cn(
          UI_MOTION.interactive,
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] motion-safe:hover:-translate-y-0.5",
          active ? "border-primary/40 bg-tint/50" : null,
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
        "sticky top-14 z-10 -mx-4 mb-6 border-b border-border bg-[var(--layer)] px-4 py-2 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8",
        className,
      )}
    >
      <ul className="flex flex-wrap gap-1">
        {items.map((item) => (
          <li key={item.href}>
            <a
              href={item.href}
              className={cn(
                "inline-flex min-h-10 items-center rounded-lg px-2.5 py-2 text-sm font-medium xl:min-h-0 xl:py-1.5 xl:text-xs",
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
    <EmptyState
      variant="dashed"
      description={message}
      action={action}
      className={className}
    />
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
      className={cn("px-5 py-[1.125rem]", UI_ELEVATION.surface, "hover:shadow-card", className)}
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
        "group flex items-start gap-3 p-3.5",
        UI_ELEVATION.surface,
        UI_MOTION.interactive,
        "motion-safe:hover:-translate-y-0.5",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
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
    <div
      className={cn(
        "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 min-[1920px]:grid-cols-4 min-[2560px]:grid-cols-5",
        className,
      )}
    >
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
        "flex items-start gap-3 p-4",
        UI_ELEVATION.surface,
        UI_MOTION.interactive,
        "hover:bg-tint/30",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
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
