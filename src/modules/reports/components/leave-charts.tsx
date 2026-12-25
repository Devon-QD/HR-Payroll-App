"use client";

import { useId, useState, type CSSProperties } from "react";

import { monthLabel } from "@/src/modules/reports/lib/insights-math";
import {
  daysBetween,
  formatDays,
  type Absence,
  type MonthTypeCell,
  type PacePoint,
  type ReportLeaveType,
} from "@/src/modules/reports/lib/leave-report-math";

/** One colour per leave type, from its fixed slot; types past the fifth share "Other". */
export function seriesColour(slot: number): string {
  return slot >= 0 ? `var(--viz-${slot + 1})` : "var(--muted-foreground)";
}

type Series = { key: string; name: string; slot: number };

/** Leave types as chart series: the first five by name, the rest folded into "Other". */
function toSeries(types: readonly ReportLeaveType[], typeIds: readonly string[]): { series: Series[]; seriesOf: (typeId: string) => string } {
  const byId = new Map(types.map((t) => [t.id, t]));
  const series: Series[] = [];
  let other = false;
  for (const type of types) {
    if (!typeIds.includes(type.id)) continue;
    if (type.slot >= 0) series.push({ key: type.id, name: type.name, slot: type.slot });
    else other = true;
  }
  if (other) series.push({ key: "other", name: "Other", slot: -1 });
  return { series, seriesOf: (typeId) => ((byId.get(typeId)?.slot ?? -1) >= 0 ? typeId : "other") };
}

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return Math.max(1, nice * exp);
}

function Legend({ items, booked }: { items: { name: string; colour: string }[]; booked?: boolean }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-hidden>
      {items.map((item) => (
        <span key={item.name} className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: item.colour }} />
          {item.name}
        </span>
      ))}
      {booked ? (
        <span className="flex items-center gap-1.5">
          <svg width="10" height="10" aria-hidden>
            <rect width="10" height="10" rx="2" fill="none" stroke="var(--muted-foreground)" />
            <path d="M0,10 L10,0 M-2,4 L4,-2 M6,12 L12,6" stroke="var(--muted-foreground)" strokeWidth="1.5" />
          </svg>
          Booked ahead
        </span>
      ) : null}
    </span>
  );
}

function TableView({ headers, rows }: { headers: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-xs print:hidden">
      <summary className="cursor-pointer text-muted-foreground hover:text-heading">Show numbers</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-right tabular-nums">
          <thead className="text-muted-foreground">
            <tr>
              {headers.map((h, i) => (
                <th key={h} className={`py-1 font-medium ${i === 0 ? "text-left" : ""}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className="border-t border-border">
                {row.map((cell, i) => (
                  <td key={i} className={`py-1 ${i === 0 ? "text-left" : ""}`}>
                    {cell}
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

/* ------------------------------------------------------------------ */
/* Balance rings                                                       */
/* ------------------------------------------------------------------ */

export type RingInput = {
  name: string;
  slot: number;
  used: number;
  booked: number;
  /** Null when the period has no entitlement to measure against. */
  left: number | null;
  entitlement: number | null;
};

/** One ring per leave type: used, booked ahead and left of the year's days. */
export function BalanceRings({ rings }: { rings: RingInput[] }) {
  const id = useId().replace(/:/g, "");
  if (rings.length === 0) return null;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="leave-balance-rings">
      {rings.map((ring, index) => {
        const colour = seriesColour(ring.slot);
        const left = Math.max(0, ring.left ?? 0);
        const total = ring.left == null ? 0 : ring.used + ring.booked + left;
        const r = 34;
        const c = 2 * Math.PI * r;
        const gap = total > 0 && (ring.used > 0 ? 1 : 0) + (ring.booked > 0 ? 1 : 0) + (left > 0 ? 1 : 0) > 1 ? 3 : 0;
        const parts =
          total > 0
            ? [
                { value: ring.used, stroke: colour, pattern: false },
                { value: ring.booked, stroke: `url(#${id}-hatch-${index})`, pattern: true },
                { value: left, stroke: "var(--muted)", pattern: false },
              ]
            : [];
        let offset = 0;
        return (
          <li key={ring.name} className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
            <svg viewBox="0 0 84 84" className="size-20 shrink-0" role="img" aria-label={`${ring.name}: ${formatDays(ring.used)} used, ${formatDays(ring.booked)} booked ahead${ring.left == null ? "" : `, ${formatDays(left)} left`}`}>
              <defs>
                <pattern id={`${id}-hatch-${index}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="4" height="4" fill={colour} opacity="0.3" />
                  <line x1="0" y1="0" x2="0" y2="4" stroke={colour} strokeWidth="2" />
                </pattern>
              </defs>
              <circle cx="42" cy="42" r={r} fill="none" stroke="var(--muted)" strokeWidth="8" />
              {parts.map((part, i) => {
                if (part.value <= 0) return null;
                const length = Math.max(0, (part.value / total) * c - gap);
                const el = (
                  <circle
                    key={i}
                    cx="42"
                    cy="42"
                    r={r}
                    fill="none"
                    stroke={part.stroke}
                    strokeWidth="8"
                    strokeDasharray={`${length} ${c - length}`}
                    strokeDashoffset={-offset}
                    transform="rotate(-90 42 42)"
                    className="nx-viz-fade"
                    style={{ "--i": i } as CSSProperties}
                  />
                );
                offset += (part.value / total) * c;
                return el;
              })}
              {total === 0 && ring.used + ring.booked > 0 ? (
                <circle cx="42" cy="42" r={r} fill="none" stroke={colour} strokeWidth="8" className="nx-viz-fade" />
              ) : null}
              <text x="42" y="44" textAnchor="middle" fontSize="17" fontWeight="600" fill="var(--heading)">
                {ring.left == null ? formatDays(ring.used + ring.booked) : formatDays(left)}
              </text>
              <text x="42" y="58" textAnchor="middle" fontSize="9" fill="var(--muted-foreground)">
                {ring.left == null ? "days" : "left"}
              </text>
            </svg>
            <div className="min-w-0 text-xs">
              <p className="flex items-start gap-1.5 text-sm leading-tight font-semibold text-heading">
                <span aria-hidden className="mt-1 inline-block size-2 shrink-0 rounded-full" style={{ background: colour }} />
                {ring.name}
              </p>
              <p className="mt-1 text-muted-foreground">
                <span className="font-medium text-heading tabular-nums">{formatDays(ring.used)}</span>
                {ring.entitlement != null ? ` of ${formatDays(ring.entitlement)}` : ""} used
              </p>
              {ring.booked > 0 ? (
                <p className="text-muted-foreground">
                  <span className="font-medium text-heading tabular-nums">{formatDays(ring.booked)}</span> booked ahead
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Month by month, stacked by leave type                               */
/* ------------------------------------------------------------------ */

export function MonthlyLeaveBars({
  months,
  monthly,
  types,
  title = "Month by month",
  testId = "leave-monthly-bars",
}: {
  months: string[];
  monthly: { typeId: string; cells: MonthTypeCell[] }[];
  types: ReportLeaveType[];
  title?: string;
  testId?: string;
}) {
  const id = useId().replace(/:/g, "");
  const [active, setActive] = useState<number | null>(null);
  const { series, seriesOf } = toSeries(types, monthly.map((m) => m.typeId));

  // Fold the cells into series (types past the fifth share "Other").
  const cells = new Map<string, MonthTypeCell[]>();
  for (const entry of monthly) {
    const key = seriesOf(entry.typeId);
    const target = cells.get(key) ?? months.map(() => ({ used: 0, booked: 0 }));
    entry.cells.forEach((cell, i) => {
      target[i] = { used: target[i]!.used + cell.used, booked: target[i]!.booked + cell.booked };
    });
    cells.set(key, target);
  }
  const totals = months.map((_, i) => series.reduce((acc, s) => acc + (cells.get(s.key)?.[i]?.used ?? 0) + (cells.get(s.key)?.[i]?.booked ?? 0), 0));
  const anyBooked = series.some((s) => cells.get(s.key)?.some((c) => c.booked > 0));

  if (totals.every((t) => t === 0)) {
    return (
      <figure className="space-y-2" data-testid={testId}>
        <figcaption className="text-sm font-semibold text-heading">{title}</figcaption>
        <p className="text-sm text-muted-foreground">No leave in this period.</p>
      </figure>
    );
  }

  const width = 640;
  const height = 200;
  const max = niceMax(Math.max(...totals));
  const pad = { top: 14, right: 8, bottom: 22, left: 34 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const band = plotW / months.length;
  const barW = Math.max(4, Math.min(26, band - 6));
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const labelEvery = months.length > 24 ? 3 : months.length > 14 ? 2 : 1;

  return (
    <figure className="space-y-2" data-testid={testId}>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-heading">{title}</span>
        <Legend items={series.map((s) => ({ name: s.name, colour: seriesColour(s.slot) }))} booked={anyBooked} />
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="group" aria-label={`${title}: days of leave per month by leave type`}>
          <defs>
            {series.map((s) => (
              <pattern key={s.key} id={`${id}-h-${s.key}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="5" height="5" fill={seriesColour(s.slot)} opacity="0.25" />
                <line x1="0" y1="0" x2="0" y2="5" stroke={seriesColour(s.slot)} strokeWidth="2.2" />
              </pattern>
            ))}
          </defs>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={pad.left} x2={width - pad.right} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" />
              <text x={pad.left - 6} y={y(max * f) + 3} textAnchor="end" fontSize={10} fill="var(--muted-foreground)">
                {formatDays(max * f)}
              </text>
            </g>
          ))}
          {months.map((month, i) => {
            const x = pad.left + i * band + (band - barW) / 2;
            let base = 0;
            const segments: { from: number; to: number; fill: string; key: string }[] = [];
            for (const s of series) {
              const cell = cells.get(s.key)?.[i];
              if (!cell) continue;
              if (cell.used > 0) {
                segments.push({ from: base, to: base + cell.used, fill: seriesColour(s.slot), key: `${s.key}-u` });
                base += cell.used;
              }
              if (cell.booked > 0) {
                segments.push({ from: base, to: base + cell.booked, fill: `url(#${id}-h-${s.key})`, key: `${s.key}-b` });
                base += cell.booked;
              }
            }
            return (
              <g key={month} opacity={active === null || active === i ? 1 : 0.55}>
                {segments.map((seg, si) => {
                  const top = y(seg.to);
                  const bottom = y(seg.from);
                  const isTop = si === segments.length - 1;
                  // A 2px surface gap between stacked segments.
                  const h = Math.max(1, bottom - top - (si > 0 ? 2 : 0));
                  const r = isTop ? Math.min(4, barW / 2, h) : 0;
                  const d = `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`;
                  return <path key={seg.key} d={d} fill={seg.fill} className="nx-viz-grow-y" style={{ "--i": i } as CSSProperties} />;
                })}
                {i % labelEvery === 0 ? (
                  <text x={pad.left + i * band + band / 2} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
                    {monthLabel(month, i === 0 || month.endsWith("-01"))}
                  </text>
                ) : null}
                <rect
                  x={pad.left + i * band}
                  y={pad.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  tabIndex={0}
                  role="img"
                  aria-label={`${monthLabel(month, true)}: ${formatDays(totals[i]!)} days`}
                  onPointerEnter={() => setActive(i)}
                  onPointerLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className="outline-none"
                />
              </g>
            );
          })}
        </svg>
        {active !== null ? (
          <div
            role="status"
            className="pointer-events-none absolute top-0 min-w-[9rem] rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs shadow-sm"
            style={{ left: `${Math.min(75, Math.max(0, ((pad.left + active * band) / width) * 100))}%` }}
          >
            <p className="text-muted-foreground">{monthLabel(months[active]!, true)}</p>
            {series.map((s) => {
              const cell = cells.get(s.key)?.[active];
              if (!cell || cell.used + cell.booked === 0) return null;
              return (
                <p key={s.key} className="flex items-center gap-1.5">
                  <span className="inline-block size-2 rounded-sm" style={{ background: seriesColour(s.slot) }} aria-hidden />
                  <span className="font-semibold text-heading tabular-nums">{formatDays(cell.used + cell.booked)}</span>
                  <span className="text-muted-foreground">
                    {s.name}
                    {cell.booked > 0 ? ` (${formatDays(cell.booked)} ahead)` : ""}
                  </span>
                </p>
              );
            })}
            <p className="mt-0.5 border-t border-border pt-0.5 text-muted-foreground">
              Total <span className="font-semibold text-heading tabular-nums">{formatDays(totals[active]!)}</span>
            </p>
          </div>
        ) : null}
      </div>
      <TableView
        headers={["Month", ...series.map((s) => s.name), "Total"]}
        rows={months.map((m, i) => [
          monthLabel(m, true),
          ...series.map((s) => formatDays((cells.get(s.key)?.[i]?.used ?? 0) + (cells.get(s.key)?.[i]?.booked ?? 0))),
          formatDays(totals[i]!),
        ])}
      />
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Pace: days used so far against an even pace                         */
/* ------------------------------------------------------------------ */

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00.000Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export function PaceChart({
  points,
  totalDays,
  entitlement,
  periodFrom,
  periodTo,
  evenPaceToday,
  usedToday,
}: {
  points: PacePoint[];
  totalDays: number;
  entitlement: number;
  periodFrom: string;
  periodTo: string;
  evenPaceToday: number;
  usedToday: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const width = 380;
  const height = 210;
  const pad = { top: 14, right: 62, bottom: 22, left: 30 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = niceMax(Math.max(entitlement, usedToday));
  const x = (dayIndex: number) => pad.left + (dayIndex / Math.max(1, totalDays - 1)) * plotW;
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const last = points.length - 1;
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.used).toFixed(1)}`).join(" ");
  const behind = usedToday < evenPaceToday;
  const step = Math.max(1, Math.floor(points.length / 120));
  const sampled = points.filter((_, i) => i % step === 0 || i === last);

  return (
    <figure className="space-y-2" data-testid="leave-pace-chart">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-heading">Vacation pace</span>
          <span className="block text-xs text-muted-foreground">
            {formatDays(usedToday)} used so far; an even pace would be {formatDays(evenPaceToday)} by now.
            {behind ? " Below the line means days are building up for the end of the year." : ""}
          </span>
        </span>
        <span className="flex gap-3 text-xs text-muted-foreground" aria-hidden>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3" style={{ background: "var(--viz-1)" }} />
            Used
          </span>
          <span className="flex items-center gap-1.5">
            <svg width="14" height="4">
              <line x1="0" x2="14" y1="2" y2="2" stroke="var(--muted-foreground)" strokeWidth="2" strokeDasharray="3 2" />
            </svg>
            Even pace
          </span>
        </span>
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={`Vacation used ${formatDays(usedToday)} days against an even pace of ${formatDays(evenPaceToday)}`}>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={pad.left} x2={pad.left + plotW} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" />
              <text x={pad.left - 6} y={y(max * f) + 3} textAnchor="end" fontSize={10} fill="var(--muted-foreground)">
                {formatDays(max * f)}
              </text>
            </g>
          ))}
          <text x={pad.left} y={height - 6} fontSize={10} fill="var(--muted-foreground)">
            {shortDate(periodFrom)}
          </text>
          <text x={pad.left + plotW} y={height - 6} textAnchor="end" fontSize={10} fill="var(--muted-foreground)">
            {shortDate(periodTo)}
          </text>
          <line x1={x(0)} y1={y(0)} x2={x(totalDays - 1)} y2={y(entitlement)} stroke="var(--muted-foreground)" strokeWidth={2} strokeDasharray="4 3" opacity={0.7} />
          <text x={x(totalDays - 1) + 6} y={y(entitlement) + 3} fontSize={10} fill="var(--muted-foreground)">
            {formatDays(entitlement)} days
          </text>
          {points.length > 0 ? (
            <>
              <path d={path} fill="none" stroke="var(--viz-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" pathLength={1} className="nx-viz-draw" />
              <circle cx={x(last)} cy={y(usedToday)} r={4} fill="var(--viz-1)" stroke="var(--card)" strokeWidth={2} />
              <text x={x(last) + 8} y={y(usedToday) + 3} fontSize={10} fontWeight={600} fill="var(--heading)">
                {formatDays(usedToday)} used
              </text>
            </>
          ) : null}
          {active !== null && points[active] ? (
            <line x1={x(active)} x2={x(active)} y1={pad.top} y2={pad.top + plotH} stroke="var(--border-strong)" />
          ) : null}
          {sampled.map((p) => {
            const i = points.indexOf(p);
            const w = (plotW / Math.max(1, totalDays - 1)) * step;
            return (
              <rect
                key={p.date}
                x={x(i) - w / 2}
                y={pad.top}
                width={w}
                height={plotH}
                fill="transparent"
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
              />
            );
          })}
        </svg>
        {active !== null && points[active] ? (
          <div
            role="status"
            className="pointer-events-none absolute top-0 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs shadow-sm"
            style={{ left: `${Math.min(70, Math.max(0, (x(active) / width) * 100))}%` }}
          >
            <p className="text-muted-foreground">{shortDate(points[active]!.date)}</p>
            <p>
              <span className="font-semibold text-heading tabular-nums">{formatDays(points[active]!.used)}</span> used
            </p>
            <p className="text-muted-foreground">
              Even pace {formatDays((entitlement * (active + 1)) / totalDays)}
            </p>
          </div>
        ) : null}
      </div>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* This period against a year earlier                                  */
/* ------------------------------------------------------------------ */

export function CompareBars({
  rows,
  currentLabel,
  previousLabel,
}: {
  rows: { name: string; slot: number; current: number; previous: number }[];
  currentLabel: string;
  previousLabel: string;
}) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.current, r.previous]));
  return (
    <figure className="space-y-2" data-testid="leave-compare-bars">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-heading">Compared with a year earlier</span>
        <span className="flex gap-3 text-xs text-muted-foreground" aria-hidden>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-sm bg-heading/70" />
            {currentLabel}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block size-2.5 rounded-sm bg-muted-foreground/35" />
            {previousLabel}
          </span>
        </span>
      </figcaption>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No leave in either period.</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((row, index) => {
            const change = row.current - row.previous;
            return (
              <li key={row.name} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 text-sm">
                <span className="row-span-2 flex items-center gap-1.5 truncate text-muted-foreground">
                  <span aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ background: seriesColour(row.slot) }} />
                  {row.name}
                </span>
                <span className="h-2.5">
                  <span className="nx-viz-grow-x block h-2.5 rounded-r-[4px]" style={{ width: `${Math.max(row.current > 0 ? 2 : 0, (row.current / max) * 100)}%`, background: seriesColour(row.slot), "--i": index } as CSSProperties} />
                </span>
                <span className="text-right font-medium tabular-nums text-heading">{formatDays(row.current)}</span>
                <span className="h-2.5">
                  <span className="nx-viz-grow-x block h-2.5 rounded-r-[4px] bg-muted-foreground/35" style={{ width: `${Math.max(row.previous > 0 ? 2 : 0, (row.previous / max) * 100)}%`, "--i": index } as CSSProperties} />
                </span>
                <span className="text-right text-xs tabular-nums text-muted-foreground">
                  {formatDays(row.previous)}
                  {change !== 0 ? ` (${change > 0 ? "+" : "−"}${formatDays(Math.abs(change))})` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <TableView headers={["Leave type", currentLabel, previousLabel]} rows={rows.map((r) => [r.name, formatDays(r.current), formatDays(r.previous)])} />
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Small single-series columns (weekday, month of year, length)         */
/* ------------------------------------------------------------------ */

export function SmallColumns({
  title,
  note,
  labels,
  values,
  unit = "days",
  testId,
}: {
  title: string;
  note?: string;
  labels: readonly string[];
  values: readonly number[];
  unit?: string;
  testId?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...values);
  const width = 240;
  const height = 130;
  const pad = { top: 18, bottom: 20, side: 2 };
  const plotH = height - pad.top - pad.bottom;
  const band = (width - pad.side * 2) / labels.length;
  const barW = Math.min(28, band - 8);
  return (
    <figure className="space-y-2" data-testid={testId}>
      <figcaption>
        <span className="block text-sm font-semibold text-heading">{title}</span>
        {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
      </figcaption>
      {max <= 0 ? (
        <p className="text-sm text-muted-foreground">Nothing in this period.</p>
      ) : (
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={`${title}: ${labels.map((l, i) => `${l} ${formatDays(values[i] ?? 0)}`).join(", ")}`}>
          <line x1={pad.side} x2={width - pad.side} y1={pad.top + plotH} y2={pad.top + plotH} stroke="var(--border)" />
          {labels.map((label, i) => {
            const v = values[i] ?? 0;
            const h = (v / max) * plotH;
            const x = pad.side + i * band + (band - barW) / 2;
            const top = pad.top + plotH - h;
            const r = Math.min(4, barW / 2, h);
            const d = h <= 0 ? "" : `M${x},${pad.top + plotH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${pad.top + plotH} Z`;
            return (
              <g key={`${i}-${label}`} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(null)}>
                <title>{`${label}: ${formatDays(v)} ${unit}`}</title>
                {d ? <path d={d} fill="var(--viz-1)" opacity={active === null || active === i ? 1 : 0.55} className="nx-viz-grow-y" style={{ "--i": i } as CSSProperties} /> : null}
                {v > 0 ? (
                  <text x={x + barW / 2} y={top - 4} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--heading)">
                    {formatDays(v)}
                  </text>
                ) : null}
                <text x={pad.side + i * band + band / 2} y={height - 5} textAnchor="middle" fontSize={10} fill="var(--muted-foreground)">
                  {label}
                </text>
                <rect x={pad.side + i * band} y={pad.top} width={band} height={plotH} fill="transparent" />
              </g>
            );
          })}
        </svg>
      )}
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Absence timeline: each stretch of time off across the period         */
/* ------------------------------------------------------------------ */

export function AbsenceTimeline({
  absences,
  types,
  periodFrom,
  periodTo,
  months,
}: {
  absences: Absence[];
  types: ReportLeaveType[];
  periodFrom: string;
  periodTo: string;
  months: string[];
}) {
  const typeById = new Map(types.map((t) => [t.id, t]));
  const total = Math.max(1, daysBetween(periodFrom, periodTo) + 1);
  const pos = (iso: string) => (Math.min(Math.max(daysBetween(periodFrom, iso), 0), total) / total) * 100;
  const labelEvery = months.length > 24 ? 3 : months.length > 14 ? 2 : 1;
  const presentTypes = types.filter((t) => absences.some((a) => a.leaveTypeId === t.id));
  return (
    <figure className="space-y-2" data-testid="leave-absence-timeline">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-heading">Each time off</span>
          <span className="block text-xs text-muted-foreground">One block per absence; leave either side of a weekend or holiday is one absence.</span>
        </span>
        <Legend items={presentTypes.map((t) => ({ name: t.name, colour: seriesColour(t.slot) }))} />
      </figcaption>
      {absences.length === 0 ? (
        <p className="text-sm text-muted-foreground">No time off in this period.</p>
      ) : (
        <div>
          <div className="relative h-9 rounded-md bg-muted/50">
            {absences.map((absence, index) => {
              const type = typeById.get(absence.leaveTypeId);
              const left = pos(absence.start);
              const right = pos(addOneDay(absence.end));
              return (
                <span
                  key={`${absence.start}-${absence.leaveTypeId}`}
                  title={`${type?.name ?? "Leave"}: ${shortDate(absence.start)}${absence.end !== absence.start ? ` – ${shortDate(absence.end)}` : ""}, ${formatDays(absence.days)} day${absence.days === 1 ? "" : "s"}`}
                  className="nx-viz-fade absolute top-1.5 bottom-1.5 rounded-[3px] ring-2 ring-card"
                  style={{ left: `${left}%`, width: `max(4px, ${right - left}%)`, background: seriesColour(type?.slot ?? -1), "--i": index } as CSSProperties}
                />
              );
            })}
          </div>
          <div className="relative mt-1 h-4 text-[10px] text-muted-foreground">
            {months.map((month, i) =>
              i % labelEvery === 0 && (i === 0 || pos(`${month}-01`) > 6) ? (
                <span key={month} className="absolute" style={{ left: `${pos(month < periodFrom.slice(0, 7) ? periodFrom : `${month}-01`)}%` }}>
                  {monthLabel(month, i === 0 || month.endsWith("-01"))}
                </span>
              ) : null,
            )}
          </div>
        </div>
      )}
      <TableView
        headers={["Leave type", "From", "To", "Days"]}
        rows={absences.map((a) => [typeById.get(a.leaveTypeId)?.name ?? "Leave", a.start, a.end, formatDays(a.days)])}
      />
    </figure>
  );
}

function addOneDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Departments: days by leave type, one stacked row each                */
/* ------------------------------------------------------------------ */

export function DepartmentBars({
  departments,
  types,
}: {
  departments: { name: string; byType: Record<string, number>; people: number }[];
  types: ReportLeaveType[];
}) {
  const typeIds = [...new Set(departments.flatMap((d) => Object.keys(d.byType)))];
  const { series, seriesOf } = toSeries(types, typeIds);
  const rows = departments
    .map((d) => {
      const parts = new Map<string, number>();
      for (const [typeId, days] of Object.entries(d.byType)) parts.set(seriesOf(typeId), (parts.get(seriesOf(typeId)) ?? 0) + days);
      const total = [...parts.values()].reduce((a, b) => a + b, 0);
      return { name: d.name, people: d.people, parts, total };
    })
    .sort((a, b) => b.total - a.total);
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <figure className="space-y-2" data-testid="leave-department-bars">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-heading">Days by department</span>
        <Legend items={series.map((s) => ({ name: s.name, colour: seriesColour(s.slot) }))} />
      </figcaption>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No leave in this period.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row, index) => (
            <li key={row.name} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-2 text-sm" title={`${row.name}: ${formatDays(row.total)} days, ${row.people} people`}>
              <span className="truncate text-muted-foreground">{row.name}</span>
              <span className="nx-viz-grow-x flex h-3 gap-[2px]" style={{ width: `${(row.total / max) * 100}%`, "--i": index } as CSSProperties}>
                {series.map((s) => {
                  const v = row.parts.get(s.key) ?? 0;
                  return v > 0 ? <span key={s.key} className="h-3 first:rounded-l-[2px] last:rounded-r-[4px]" style={{ flexGrow: v, background: seriesColour(s.slot) }} /> : null;
                })}
              </span>
              <span className="tabular-nums font-medium text-heading">
                {formatDays(row.total)}
                <span className="ml-1 text-xs font-normal text-muted-foreground">· {row.people} {row.people === 1 ? "person" : "people"}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <TableView
        headers={["Department", ...series.map((s) => s.name), "Total", "People"]}
        rows={rows.map((r) => [r.name, ...series.map((s) => formatDays(r.parts.get(s.key) ?? 0)), formatDays(r.total), r.people])}
      />
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Paid and unpaid days, one split bar                                  */
/* ------------------------------------------------------------------ */

export function PaidSplit({ paid, unpaid }: { paid: number; unpaid: number }) {
  const total = paid + unpaid;
  return (
    <figure className="space-y-2" data-testid="leave-paid-split">
      <figcaption className="text-sm font-semibold text-heading">Paid and unpaid days</figcaption>
      {total <= 0 ? (
        <p className="text-sm text-muted-foreground">No leave in this period.</p>
      ) : (
        <>
          <div className="flex h-3 gap-[2px]" role="img" aria-label={`Paid ${formatDays(paid)} days, unpaid ${formatDays(unpaid)} days`}>
            {paid > 0 ? <span className="nx-viz-grow-x h-3 rounded-l-[2px] last:rounded-r-[4px]" style={{ flexGrow: paid, background: "var(--viz-1)" }} /> : null}
            {unpaid > 0 ? <span className="nx-viz-grow-x h-3 rounded-r-[4px] first:rounded-l-[2px]" style={{ flexGrow: unpaid, background: "var(--viz-2)" }} /> : null}
          </div>
          <p className="flex gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: "var(--viz-1)" }} />
              Paid <span className="font-semibold text-heading tabular-nums">{formatDays(paid)}</span> ({Math.round((paid / total) * 100)}%)
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: "var(--viz-2)" }} />
              Unpaid <span className="font-semibold text-heading tabular-nums">{formatDays(unpaid)}</span> ({Math.round((unpaid / total) * 100)}%)
            </span>
          </p>
        </>
      )}
    </figure>
  );
}
