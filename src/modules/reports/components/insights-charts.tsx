"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { monthLabel, type MonthKey } from "@/src/modules/reports/lib/insights-math";

/**
 * The validated chart palette (light/dark via theme tokens). Each chart on a
 * page takes its own slot, so the eye can tell the measures apart; a chart
 * with two series takes two.
 */
export const VIZ = {
  blue: "var(--viz-1)",
  orange: "var(--viz-2)",
  teal: "var(--viz-3)",
  amber: "var(--viz-4)",
  pink: "var(--viz-5)",
} as const;
export type VizColor = keyof typeof VIZ;
const DEFAULT_COLORS = [VIZ.blue, VIZ.orange] as const;

/**
 * Charts grow in when they come into view, not when the page loads, so the
 * ones further down are not already finished by the time someone scrolls to
 * them. Until then the marks wait at their start (data-viz-wait). Nothing
 * waits with reduced motion, in print, or without JavaScript.
 */
function useGrowInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const reduce =
      document.documentElement.hasAttribute("data-reduce-motion") ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const box = node.getBoundingClientRect();
    // Already on screen: its load animation is running; leave it.
    if (box.top < window.innerHeight && box.bottom > 0) return;
    setWaiting(true);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setWaiting(false);
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, waitProps: waiting ? { "data-viz-wait": "" } : {} };
}
/** The year-earlier line: recessive ink, dashed, never a third hue. */
const REFERENCE_COLOR = "var(--muted-foreground)";

export type Series = { name: string; values: number[] };

/** How values are written (a name, so server pages can pass it to these client charts). */
export type ValueFormat = "number" | "money" | "days";

const FORMATTERS: Record<ValueFormat, (v: number) => string> = {
  number: (v) => Math.round(v).toLocaleString("en-US"),
  money: (v) => `$${Math.round(v).toLocaleString("en-US")}`,
  days: (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)),
};

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

function TableView({ months, series, format }: { months: MonthKey[]; series: Series[]; format: (v: number) => string }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-muted-foreground hover:text-heading">Show as table</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-right tabular-nums">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-medium">Month</th>
              {series.map((s) => (
                <th key={s.name} className="py-1 font-medium">
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((m, i) => (
              <tr key={m} className="border-t border-border">
                <td className="py-1 text-left">{monthLabel(m, true)}</td>
                {series.map((s) => (
                  <td key={s.name} className="py-1">
                    {format(s.values[i] ?? 0)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/**
 * Columns per month, one or two series side by side. Thin bars rounded at
 * the data end, recessive grid, the latest value labelled, a legend for two
 * series, a tooltip per month (hover or keyboard), and a table view.
 */
export function MonthColumns({
  title,
  months,
  series,
  valueFormat = "number",
  testId,
  reference,
  monthHrefs,
  note,
  colors,
}: {
  title: string;
  months: MonthKey[];
  series: Series[];
  /** This chart's palette slots, one per series (blue, then orange, by default). */
  colors?: VizColor[];
  valueFormat?: ValueFormat;
  testId?: string;
  /** One-series charts: the same months a year earlier, as a dashed line. */
  reference?: Series;
  /** Where each month opens (the records behind the column). */
  monthHrefs?: string[];
  /** A short line under the title, e.g. what a click does. */
  note?: string;
}) {
  const format = FORMATTERS[valueFormat];
  const router = useRouter();
  const { ref: viewRef, waitProps } = useGrowInView<HTMLElement>();
  const seriesColor = series.map((_, i) => (colors?.[i] ? VIZ[colors[i]!] : DEFAULT_COLORS[i] ?? VIZ.blue));
  const [active, setActive] = useState<number | null>(null);
  const ref = series.length === 1 && reference && reference.values.some((v) => v > 0) ? reference : null;
  const width = 640;
  const height = 180;
  const allZero = series.every((s) => s.values.every((v) => !v));
  // Room for the widest axis label (e.g. "$250,000").
  const peak = Math.max(0, ...series.flatMap((s) => s.values), ...(ref?.values ?? []));
  const pad = { top: 16, right: 8, bottom: 22, left: Math.max(36, 8 + 6 * format(Math.max(2, niceMax(peak))).length) };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  // Whole counts need a top of at least 2, or the halfway line repeats "1".
  const max = valueFormat === "number" ? Math.max(2, niceMax(peak)) : niceMax(peak);
  const band = plotW / months.length;
  const barW = Math.min(24, (band - 6) / series.length - (series.length > 1 ? 2 : 0));
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const last = months.length - 1;

  if (allZero) {
    return (
      <figure className="space-y-2" data-testid={testId}>
        <figcaption className="text-sm font-semibold text-heading">{title}</figcaption>
        <p className="text-sm text-muted-foreground">Nothing in this period yet.</p>
      </figure>
    );
  }

  return (
    <figure ref={viewRef} {...waitProps} className="space-y-2" data-testid={testId}>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-heading">{title}</span>
          {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
        </span>
        {series.length > 1 || ref ? (
          <span className="flex gap-3 text-xs text-muted-foreground" aria-hidden>
            {series.map((s, i) => (
              <span key={s.name} className="flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-sm" style={{ background: seriesColor[i] }} />
                {s.name}
              </span>
            ))}
            {ref ? (
              <span className="flex items-center gap-1.5">
                <svg width="14" height="4" aria-hidden>
                  <line x1="0" x2="14" y1="2" y2="2" stroke={REFERENCE_COLOR} strokeWidth="2" strokeDasharray="3 2" />
                </svg>
                {ref.name}
              </span>
            ) : null}
          </span>
        ) : null}
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="group" aria-label={`${title}, last ${months.length} months`}>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={pad.left} x2={width - pad.right} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" strokeWidth={1} />
              <text x={pad.left - 6} y={y(max * f) + 3} textAnchor="end" fontSize={10} fill="var(--muted-foreground)">
                {format(max * f)}
              </text>
            </g>
          ))}
          {months.map((m, i) => {
            const x0 = pad.left + i * band;
            const groupW = series.length * barW + (series.length - 1) * 2;
            return (
              <g key={m}>
                {series.map((s, si) => {
                  const v = s.values[i] ?? 0;
                  const h = Math.max(0, (v / max) * plotH);
                  const x = x0 + (band - groupW) / 2 + si * (barW + 2);
                  const r = Math.min(4, barW / 2, h);
                  const top = pad.top + plotH - h;
                  // Rounded data end, square at the baseline.
                  const d = h <= 0 ? "" : `M${x},${pad.top + plotH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${pad.top + plotH} Z`;
                  return d ? <path key={s.name} d={d} fill={seriesColor[si]} opacity={active === null || active === i ? 1 : 0.55} className="nx-viz-grow-y" style={{ "--i": i } as CSSProperties} /> : null;
                })}
                <text x={x0 + band / 2} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
                  {monthLabel(m, i === 0)}
                </text>
                {/* Hit target: the whole month band, by pointer or keyboard. */}
                <rect
                  x={x0}
                  y={pad.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  tabIndex={0}
                  role={monthHrefs?.[i] ? "link" : "img"}
                  aria-label={`${monthLabel(m, true)}: ${[...series, ...(ref ? [ref] : [])].map((s) => `${s.name} ${format(s.values[i] ?? 0)}`).join(", ")}${monthHrefs?.[i] ? ". Open the records." : ""}`}
                  onPointerEnter={() => setActive(i)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onClick={monthHrefs?.[i] ? () => router.push(monthHrefs[i]!) : undefined}
                  onKeyDown={
                    monthHrefs?.[i]
                      ? (event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            router.push(monthHrefs[i]!);
                          }
                        }
                      : undefined
                  }
                  className={`outline-none focus-visible:stroke-[var(--focus-ring)] ${monthHrefs?.[i] ? "cursor-pointer" : ""}`}
                />
              </g>
            );
          })}
          {ref ? (
            <path
              d={ref.values.map((v, i) => `${i === 0 ? "M" : "L"}${(pad.left + i * band + band / 2).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}
              fill="none"
              stroke={REFERENCE_COLOR}
              strokeWidth={2}
              strokeDasharray="4 3"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.7}
              pointerEvents="none"
              className="nx-viz-fade"
            />
          ) : null}
          {series.length === 1 && (series[0]!.values[last] ?? 0) > 0 ? (
            <text
              x={pad.left + last * band + band / 2}
              y={y(series[0]!.values[last] ?? 0) - 4}
              textAnchor="middle"
              fontSize={10}
              fontWeight={600}
              fill="var(--heading)"
              className="nx-viz-fade"
              style={{ "--i": last } as CSSProperties}
            >
              {format(series[0]!.values[last] ?? 0)}
            </text>
          ) : null}
        </svg>
        {active !== null ? (
          <div
            role="status"
            className="pointer-events-none absolute top-0 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs shadow-sm"
            style={{ left: `${Math.min(80, Math.max(0, ((pad.left + active * band) / width) * 100))}%` }}
          >
            <p className="text-muted-foreground">{monthLabel(months[active]!, true)}</p>
            {series.map((s, i) => (
              <p key={s.name} className="flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3" style={{ background: seriesColor[i] }} aria-hidden />
                <span className="font-semibold text-heading tabular-nums">{format(s.values[active] ?? 0)}</span>
                <span className="text-muted-foreground">{s.name}</span>
              </p>
            ))}
            {ref ? (
              <p className="flex items-center gap-1.5">
                <span className="inline-block h-0 w-3 border-t-2 border-dashed" style={{ borderColor: REFERENCE_COLOR }} aria-hidden />
                <span className="font-semibold text-heading tabular-nums">{format(ref.values[active] ?? 0)}</span>
                <span className="text-muted-foreground">{ref.name}</span>
              </p>
            ) : null}
            {monthHrefs?.[active] ? <p className="mt-0.5 text-muted-foreground">Click to open</p> : null}
          </div>
        ) : null}
      </div>
      <TableView months={months} series={ref ? [...series, ref] : series} format={format} />
    </figure>
  );
}

/** Ranked horizontal bars with the value beside each (a table you can see). */
export function BarList({
  title,
  rows,
  valueFormat = "number",
  unit = "",
  empty,
  testId,
  color = "blue",
  wideLabels = false,
}: {
  title: string;
  /** Room for long names (departments, machines). */
  wideLabels?: boolean;
  /** `color` draws one row in its own colour (e.g. a toner's ink); `note` follows the value. */
  rows: { label: string; value: number; href?: string; color?: string; note?: string }[];
  /** This list's palette slot. */
  color?: VizColor;
  valueFormat?: ValueFormat;
  /** Suffix after each value, e.g. " days". */
  unit?: string;
  empty: string;
  testId?: string;
}) {
  const format = (v: number) => `${FORMATTERS[valueFormat](v)}${v === 1 && unit === " units" ? " unit" : unit}`;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const { ref: viewRef, waitProps } = useGrowInView<HTMLElement>();
  return (
    <figure ref={viewRef} {...waitProps} className="space-y-2" data-testid={testId}>
      <figcaption className="text-sm font-semibold text-heading">{title}</figcaption>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((row, index) => (
            <li key={row.label} className={`grid ${wideLabels ? "grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto]"} items-center gap-2 text-sm`} title={`${row.label}: ${format(row.value)}`}>
              {row.href ? (
                <Link href={row.href} className="truncate text-muted-foreground underline-offset-2 hover:text-heading hover:underline">
                  {row.label}
                </Link>
              ) : (
                <span className="truncate text-muted-foreground">{row.label}</span>
              )}
              <span className="h-3">
                <span className="nx-viz-grow-x block h-3 rounded-r-[4px]" style={{ width: `${Math.max(2, (row.value / max) * 100)}%`, background: row.color ?? VIZ[color], "--i": index } as CSSProperties} />
              </span>
              <span className="tabular-nums font-medium text-heading">
                {format(row.value)}
                {row.note ? <span className="ml-1 text-xs font-normal text-muted-foreground">{row.note}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
