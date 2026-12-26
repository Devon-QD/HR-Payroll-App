import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, Info, Minus, Sparkles, TriangleAlert } from "lucide-react";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";
import {
  figureChange,
  formatFigure,
  INSIGHT_PERIODS,
  type FigureChange,
  type Headline,
  type InsightPeriod,
  type KeyFigure,
} from "@/src/modules/reports/lib/insights-story";

/*
 * The pieces of People and payroll insights that need no browser state:
 * period tabs, headline tiles with a small trend, what stands out, and the
 * scorecard. Server components; the print view uses them too.
 */

const TONE_CLASS: Record<FigureChange["tone"], string> = {
  good: "bg-success-bg text-success",
  bad: "bg-destructive-bg text-destructive",
  neutral: "bg-muted text-muted-foreground",
};

/** Up, down or level, by icon and words, never colour alone. */
export function ChangeBadge({ change, className, today }: { change: FigureChange | null; className?: string; today?: boolean }) {
  if (!change) return <span className={cn("text-xs text-muted-foreground", className)}>{today ? "As of today" : "No year-earlier figure"}</span>;
  const Icon = change.direction === "up" ? ArrowUpRight : change.direction === "down" ? ArrowDownRight : Minus;
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", TONE_CLASS[change.tone], className)}
      title={`${change.words[0]!.toUpperCase()}${change.words.slice(1)}`}
    >
      <Icon className="size-3.5" aria-hidden />
      {change.text}
      <span className="sr-only">, {change.words}</span>
    </span>
  );
}

/** A small trend line: the shape of the year, the latest month marked. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2 || values.every((v) => v === 0)) return <div className="h-9" aria-hidden />;
  const width = 160;
  const height = 36;
  const pad = 4;
  const max = Math.max(...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - pad * 2);
  const y = (v: number) => pad + (1 - (v - min) / span) * (height - pad * 2);
  const line = values.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(values.length - 1).toFixed(1)},${height} L${x(0).toFixed(1)},${height} Z`;
  const last = values.length - 1;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-9 w-full overflow-visible" role="img" aria-label={label} preserveAspectRatio="none">
      <path d={area} fill="var(--viz-1)" opacity={0.1} className="nx-viz-fade" />
      <path
        d={line}
        pathLength={1}
        fill="none"
        stroke="var(--viz-1)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        className="nx-viz-draw"
      />
      <circle cx={x(last)} cy={y(values[last]!)} r={3} fill="var(--viz-1)" stroke="var(--card)" strokeWidth={1.5} />
    </svg>
  );
}

/** One headline figure: name, value, change on a year earlier, trend, and where it leads. */
export function KpiTile({ figure, href, index = 0 }: { figure: KeyFigure; href?: string; index?: number }) {
  const change = figureChange(figure);
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground" title={figure.definition}>
          {figure.label}
        </span>
        {href ? <ArrowRight className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden /> : null}
      </span>
      <span className="mt-1 block text-[1.75rem] leading-tight font-semibold tracking-tight tabular-nums text-heading">
        {formatFigure(figure.value, figure.format)}
      </span>
      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <ChangeBadge change={change} today={figure.today} />
        {change ? <span className="text-xs text-muted-foreground">vs a year earlier</span> : null}
      </span>
      <span className="mt-3 block">
        {figure.trend ? (
          <Sparkline values={figure.trend} label={`${figure.label} by month`} />
        ) : (
          <span className="block text-xs leading-snug text-muted-foreground">{figure.definition}</span>
        )}
      </span>
    </>
  );
  const className =
    "group relative flex flex-col px-5 py-4 transition-colors";
  const style = { "--i": index } as CSSProperties;
  return href ? (
    <Link href={href} className={cn(className, "hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none")} style={style} data-testid={`insights-kpi-${figure.id}`}>
      {body}
    </Link>
  ) : (
    <div className={className} style={style} data-testid={`insights-kpi-${figure.id}`}>
      {body}
    </div>
  );
}

/** The headline row: up to four tiles in one band, divided by hairlines. */
export function KpiBand({ children }: { children: React.ReactNode }) {
  return (
    <section
      aria-label="Headline figures"
      className="grid overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 print:[&>*+*]:border-l print:[&>*]:border-t-0 [&>*]:border-border max-sm:[&>*+*]:border-t sm:max-lg:[&>*:nth-child(n+3)]:border-t sm:[&>*:nth-child(even)]:border-l lg:[&>*+*]:border-l"
    >
      {children}
    </section>
  );
}

export type InsightsSection = "people" | "resources";

const SECTIONS: ReadonlyArray<{ id: InsightsSection; label: string; href: string }> = [
  { id: "people", label: "People and payroll", href: "/reports/insights" },
  { id: "resources", label: "Assets and stock", href: "/reports/insights/resources" },
];

/**
 * Which insights: People and payroll, or Assets and stock. Keeps the chosen
 * period. Shown only when the viewer may open both.
 */
export function SectionTabs({ section, period }: { section: InsightsSection; period: InsightPeriod }) {
  const query = period === "12m" ? "" : `?period=${period}`;
  return (
    <nav aria-label="Insights" className="flex gap-1 border-b border-border text-sm" data-testid="insights-sections">
      {SECTIONS.map((option) => {
        const current = option.id === section;
        return (
          <Link
            key={option.id}
            href={`${option.href}${query}`}
            aria-current={current ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 font-medium transition-colors",
              current ? "border-primary text-heading" : "border-transparent text-muted-foreground hover:border-border hover:text-heading",
            )}
          >
            {option.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Period choice as tabs: links, so each period has its own address. */
export function PeriodTabs({ period, basePath }: { period: InsightPeriod; basePath: string }) {
  return (
    <nav aria-label="Period" className="inline-flex rounded-lg border border-border bg-card p-0.5 text-sm">
      {INSIGHT_PERIODS.map((option) => {
        const current = option.id === period;
        return (
          <Link
            key={option.id}
            href={option.id === "12m" ? basePath : `${basePath}?period=${option.id}`}
            aria-current={current ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 font-medium transition-colors",
              current ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-heading",
            )}
            scroll={false}
          >
            {option.label}
          </Link>
        );
      })}
    </nav>
  );
}

const HEADLINE_ICON = { good: Check, bad: TriangleAlert, neutral: Minus } as const;

/** What stands out: at most three plain sentences. */
export function Headlines({ lines }: { lines: Headline[] }) {
  if (lines.length === 0) return null;
  return (
    <section className="rounded-xl border border-border bg-card px-5 py-4" data-testid="insights-headlines">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-heading">
        <Sparkles className="size-4 text-primary" aria-hidden />
        What stands out
      </h2>
      <ul className="space-y-1.5">
        {lines.map((line, index) => {
          const Icon = line.tone === "neutral" ? null : HEADLINE_ICON[line.tone];
          return (
            <li key={index} className="flex gap-2.5 text-sm leading-relaxed text-foreground">
              <span
                className={cn(
                  "mt-[0.45rem] inline-flex size-4 shrink-0 items-center justify-center rounded-full",
                  line.tone === "good" ? "bg-success-bg text-success" : line.tone === "bad" ? "bg-destructive-bg text-destructive" : "",
                )}
                aria-hidden
              >
                {Icon ? <Icon className="size-3" /> : <span className="size-1.5 rounded-full bg-primary" />}
              </span>
              <span>
                {line.text}
                {line.tone !== "neutral" ? <span className="sr-only"> ({line.tone === "good" ? "a good sign" : "worth a look"})</span> : null}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Every key figure beside the same period a year earlier, each with how it is worked out. */
export function Scorecard({
  figures,
  periodLabel,
  previousLabel,
  hrefs = {},
  compact = false,
}: {
  figures: KeyFigure[];
  periodLabel: string;
  previousLabel: string;
  hrefs?: Partial<Record<string, string>>;
  /** Print: definitions stay, links and hover go. */
  compact?: boolean;
}) {
  return (
    <section className={cn("rounded-xl border border-border bg-card", compact ? "" : "overflow-hidden")} data-testid="insights-scorecard">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-2">
        <h2 className="text-sm font-semibold text-heading">Scorecard</h2>
        <p className="text-xs text-muted-foreground">Each figure beside the same months a year earlier</p>
      </div>
      <div className="overflow-x-auto">
        <table className="phone-cards w-full text-sm">
          <thead>
            <tr className="border-y border-border bg-muted/40 text-xs text-muted-foreground">
              <th scope="col" className="px-5 py-2 text-left font-medium">Measure</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">{periodLabel}</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">{previousLabel}</th>
              <th scope="col" className="px-5 py-2 text-right font-medium">Change</th>
            </tr>
          </thead>
          <tbody>
            {figures.map((figure) => {
              const href = compact ? undefined : hrefs[figure.id];
              return (
                <tr key={figure.id} className="border-b border-border last:border-b-0">
                  <th scope="row" className="px-5 py-2.5 text-left font-normal">
                    <span className="flex items-center gap-1.5 font-medium text-heading">
                      {href ? (
                        <Link href={href} className="underline-offset-2 hover:underline">
                          {figure.label}
                        </Link>
                      ) : (
                        figure.label
                      )}
                      {!compact ? (
                        <span role="img" aria-label={figure.definition} title={figure.definition} className="inline-flex cursor-help">
                          <Info className="size-3.5 text-muted-foreground" aria-hidden />
                        </span>
                      ) : null}
                    </span>
                    {compact ? <span className="block text-xs text-muted-foreground">{figure.definition}</span> : null}
                  </th>
                  <td data-label={periodLabel} className="px-3 py-2.5 text-right font-semibold tabular-nums text-heading">{formatFigure(figure.value, figure.format)}</td>
                  <td data-label={previousLabel} className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{formatFigure(figure.previous, figure.format)}</td>
                  <td data-label="Change" className="px-5 py-2.5 text-right">
                    <ChangeBadge change={figureChange(figure)} today={figure.today} className="justify-end" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
