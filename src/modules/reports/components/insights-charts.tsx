"use client";

import { useState, type CSSProperties } from "react";

import { monthLabel, type MonthKey } from "@/src/modules/reports/lib/insights-math";

/** Validated categorical pair (light/dark via theme tokens). */
const SERIES_COLOR = ["var(--viz-1)", "var(--viz-2)"] as const;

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
}: {
  title: string;
  months: MonthKey[];
  series: Series[];
  valueFormat?: ValueFormat;
  testId?: string;
}) {
  const format = FORMATTERS[valueFormat];
  const [active, setActive] = useState<number | null>(null);
  const width = 640;
  const height = 180;
  const allZero = series.every((s) => s.values.every((v) => !v));
  // Room for the widest axis label (e.g. "$250,000").
  const pad = { top: 16, right: 8, bottom: 22, left: Math.max(36, 8 + 6 * format(niceMax(Math.max(0, ...series.flatMap((s) => s.values)))).length) };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const band = plotW / months.length;
  const barW = Math.min(24, (band - 6) / series.length - (series.length > 1 ? 2 : 0));
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const last = months.length - 1;

  if (allZero) {
    return (
      <figure className="space-y-2" data-testid={testId}>
        <figcaption className="text-sm font-semibold text-heading">{title}</figcaption>
        <p className="text-sm text-muted-foreground">Nothing in the last {months.length} months yet.</p>
      </figure>
    );
  }

  return (
    <figure className="space-y-2" data-testid={testId}>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-heading">{title}</span>
        {series.length > 1 ? (
          <span className="flex gap-3 text-xs text-muted-foreground" aria-hidden>
            {series.map((s, i) => (
              <span key={s.name} className="flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-sm" style={{ background: SERIES_COLOR[i] }} />
                {s.name}
              </span>
            ))}
          </span>
        ) : null}
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={`${title}, last ${months.length} months`}>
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
                  return d ? <path key={s.name} d={d} fill={SERIES_COLOR[si]} opacity={active === null || active === i ? 1 : 0.55} className="nx-viz-grow-y" style={{ "--i": i } as CSSProperties} /> : null;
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
                  aria-label={`${monthLabel(m, true)}: ${series.map((s) => `${s.name} ${format(s.values[i] ?? 0)}`).join(", ")}`}
                  onPointerEnter={() => setActive(i)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className="outline-none focus-visible:stroke-[var(--focus-ring)]"
                />
              </g>
            );
          })}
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
                <span className="inline-block h-0.5 w-3" style={{ background: SERIES_COLOR[i] }} aria-hidden />
                <span className="font-semibold text-heading tabular-nums">{format(s.values[active] ?? 0)}</span>
                <span className="text-muted-foreground">{s.name}</span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
      <TableView months={months} series={series} format={format} />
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
}: {
  title: string;
  rows: { label: string; value: number }[];
  valueFormat?: ValueFormat;
  /** Suffix after each value, e.g. " days". */
  unit?: string;
  empty: string;
  testId?: string;
}) {
  const format = (v: number) => `${FORMATTERS[valueFormat](v)}${unit}`;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <figure className="space-y-2" data-testid={testId}>
      <figcaption className="text-sm font-semibold text-heading">{title}</figcaption>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((row, index) => (
            <li key={row.label} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-2 text-sm" title={`${row.label}: ${format(row.value)}`}>
              <span className="truncate text-muted-foreground">{row.label}</span>
              <span className="h-3">
                <span className="nx-viz-grow-x block h-3 rounded-r-[4px]" style={{ width: `${Math.max(2, (row.value / max) * 100)}%`, background: SERIES_COLOR[0], "--i": index } as CSSProperties} />
              </span>
              <span className="tabular-nums font-medium text-heading">{format(row.value)}</span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
