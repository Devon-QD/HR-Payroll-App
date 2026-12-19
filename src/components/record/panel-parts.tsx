import type { ReactNode } from "react";
import { AlertTriangle, CircleAlert, Info } from "lucide-react";

import Link from "@/src/components/app/link";
import { cn } from "@/lib/utils";

/**
 * Shared parts for a side panel beside a list (inventory, assets, people):
 * an optional large photo, one big figure, a callout that says why, a short
 * activity timeline and the actions pinned at the bottom.
 */

/** The row a side panel is showing: tinted, with an accent edge. */
export const SELECTED_ROW_CLASS = "bg-primary/10 shadow-[inset_3px_0_0_var(--color-primary)]";

/** A large photo at the top of the panel. Render nothing when there is no photo. */
export function PanelPhoto({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="flex h-44 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/40">
      {/* eslint-disable-next-line @next/next/no-img-element -- private file behind a permission check, not a static asset */}
      <img src={src} alt={alt} className="max-h-full max-w-full object-contain" loading="lazy" />
    </div>
  );
}

/** One big figure ("3 available") with an optional badge beside it. */
export function PanelFigure({ value, label, badge }: { value: ReactNode; label?: ReactNode; badge?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <p className="min-w-0 text-3xl leading-none font-semibold tracking-tight text-heading tabular-nums">
        {value}
        {label ? <span className="ml-1.5 text-base font-medium text-muted-foreground">{label}</span> : null}
      </p>
      {badge ? <span className="shrink-0">{badge}</span> : null}
    </div>
  );
}

const CALLOUT = {
  warning: { box: "border-warning/40 bg-warning-bg text-warning-ink", icon: AlertTriangle },
  danger: { box: "border-destructive/30 bg-destructive/10 text-destructive", icon: CircleAlert },
  info: { box: "border-border bg-tint text-foreground", icon: Info },
} as const;

/** A one-line notice that says what is wrong and why. */
export function PanelCallout({ tone = "warning", children }: { tone?: keyof typeof CALLOUT; children: ReactNode }) {
  const { box, icon: Icon } = CALLOUT[tone];
  return (
    <div className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm", box)} role="status">
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A small titled block inside the panel ("Storage location", "Recent movement"). */
export function PanelSection({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("border-t border-border pt-3", className)}>
      <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export type TimelineEntry = {
  id: string;
  title: ReactNode;
  meta: string;
  href?: string;
  /** in: added (hollow green ring); out: taken away (filled dot); neutral: hollow grey ring. */
  tone?: "in" | "out" | "neutral";
  aside?: ReactNode;
};

/** Recent activity as dots on a line, newest first. */
export function ActivityTimeline({ entries, empty = "Nothing yet." }: { entries: TimelineEntry[]; empty?: string }) {
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="relative space-y-3 text-sm">
      {entries.map((e, i) => (
        <li key={e.id} className="relative flex items-start gap-3 pl-5">
          {i < entries.length - 1 ? <span aria-hidden className="absolute top-3 bottom-[-0.875rem] left-[5px] w-px bg-border" /> : null}
          <span
            aria-hidden
            className={cn(
              "absolute top-1.5 left-0 size-[11px] rounded-full border-2",
              e.tone === "in" ? "border-success bg-card" : e.tone === "out" ? "border-primary bg-primary" : "border-muted-foreground bg-card",
            )}
          />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-foreground">
              {e.href ? (
                <Link href={e.href} className="hover:underline">
                  {e.title}
                </Link>
              ) : (
                e.title
              )}
            </p>
            <p className="truncate text-xs text-muted-foreground">{e.meta}</p>
          </div>
          {e.aside ? <div className="shrink-0 text-right tabular-nums">{e.aside}</div> : null}
        </li>
      ))}
    </ol>
  );
}

/** The panel's main actions, at the bottom: the everyday one filled first. */
export function PanelActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 [&>*]:flex-1 [&>*]:sm:flex-none">{children}</div>;
}
