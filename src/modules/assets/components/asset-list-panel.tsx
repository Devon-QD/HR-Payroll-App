import Link from "next/link";
import type { ReactNode } from "react";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The Assets admin pages' layout: a compact list on the left and the picked
 * item (or the "add" form) in a panel on the right. On narrow screens the
 * panel comes first when something is picked, so it is not below a long list.
 */
export function AssetListPanelLayout({
  list,
  panel,
  panelFirst = false,
}: {
  list: ReactNode;
  panel: ReactNode;
  /** Something is picked: show the panel above the list on narrow screens. */
  panelFirst?: boolean;
}) {
  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start">
      <div className={cn("min-w-0", panelFirst ? "order-2 lg:order-none" : undefined)}>{list}</div>
      <div className={cn("min-w-0", panelFirst ? "order-1 lg:order-none" : undefined)}>{panel}</div>
    </div>
  );
}

export function AssetSidePanel({
  label,
  eyebrow,
  title,
  closeHref,
  testId,
  children,
}: {
  label: string;
  eyebrow?: ReactNode;
  title: ReactNode;
  closeHref?: string;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      data-testid={testId}
      className="@container rounded-xl border border-border bg-card p-5 shadow-sm lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {eyebrow ? <p className="text-xs text-muted-foreground">{eyebrow}</p> : null}
          <h2 className="mt-0.5 text-lg font-semibold leading-snug break-words">{title}</h2>
        </div>
        {closeHref ? (
          <Link
            href={closeHref}
            aria-label="Close"
            title="Close"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </Link>
        ) : null}
      </div>
      <div className="mt-4 space-y-5">{children}</div>
    </aside>
  );
}

/** A label / value list for the panel. Empty values are left out. */
export function PanelFacts({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
      {items.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The bordered list on the left; each row is a link that picks the item. */
export function AssetPickList({ label, testId, children }: { label: string; testId?: string; children: ReactNode }) {
  return (
    <ul aria-label={label} data-testid={testId} className="overflow-hidden rounded-xl border border-border bg-card">
      {children}
    </ul>
  );
}

export function AssetPickRow({
  href,
  selected,
  depth = 0,
  children,
  end,
}: {
  href: string;
  selected: boolean;
  depth?: number;
  children: ReactNode;
  /** Right-hand text, e.g. a count. */
  end?: ReactNode;
}) {
  return (
    <li className="border-t border-border/60 first:border-t-0">
      <Link
        href={href}
        scroll={false}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "flex min-h-11 items-center gap-3 py-2.5 pr-4 text-sm transition-colors",
          selected ? "bg-primary/10" : "hover:bg-muted/60",
        )}
        style={{ paddingLeft: `${1 + Math.min(depth, 6) * 1.5}rem` }}
      >
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">{children}</span>
        {end !== undefined ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{end}</span> : null}
      </Link>
    </li>
  );
}

export function Pill({ tone = "muted", children }: { tone?: "muted" | "warning"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        tone === "warning" ? "bg-warning/10 text-warning-ink" : "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

/** Builds "?key=value" links that keep the page's other parameters. */
export function withParams(path: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}
