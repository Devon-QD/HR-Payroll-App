/**
 * The detailed side of the stock consumption report: how much was given out,
 * how often, how fast, and where it went (colour, department, person,
 * machine), month by month. Pure and client-safe; the page, the Excel
 * download and the printout all read it.
 */
import { monthOf, type MonthKey } from "@/src/modules/reports/lib/insights-math";

export type DetailGroup = { key: string; label: string } | null;

export type DetailLine = {
  /** ISO date the stock was issued. */
  date: string;
  transactionId: string;
  quantity: number;
  item: { id: string; name: string; unit: string };
  colour: string | null;
  department: DetailGroup;
  person: DetailGroup;
  machine: DetailGroup;
};

export type ShareRow = { key: string; label: string; units: number; issues: number; share: number };

export type ItemPace = {
  id: string;
  name: string;
  unit: string;
  units: number;
  issues: number;
  /** Units a month over the period. */
  perMonth: number;
  /** One issue about every this many days (null with a single issue). */
  everyDays: number | null;
  lastIssued: string;
  onHand: number | null;
  /** Months the stock on hand lasts at this pace (null when nothing is used). */
  monthsLeft: number | null;
};

export type ConsumptionDetail = {
  months: MonthKey[];
  monthlyUnits: number[];
  monthlyIssues: number[];
  units: number;
  /** The unit when every item is counted the same way, else null ("units"). */
  unit: string | null;
  issues: number;
  perMonth: number;
  everyDays: number | null;
  days: number;
  /** Days "how often" is worked out over (a month at least). */
  rateDays: number;
  byColour: ShareRow[];
  byDepartment: ShareRow[];
  byPerson: ShareRow[];
  byMachine: ShareRow[];
  items: ItemPace[];
};

const DAY = 86_400_000;
const AVG_MONTH_DAYS = 30.44;
const MAX_MONTHS = 24;
const MIN_RATE_DAYS = 30;
const round1 = (n: number) => Math.round(n * 10) / 10;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY) + 1;

/** One issue about every this many days (null with fewer than two). */
export function everyDaysOf(rateDays: number, issues: number): number | null {
  return issues > 1 ? Math.max(1, Math.round(rateDays / issues)) : null;
}

function monthsFrom(from: string, to: string): MonthKey[] {
  const keys: MonthKey[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number) as [number, number];
  const end = to.slice(0, 7);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    keys.push(key);
    if (key >= end) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return keys.slice(-MAX_MONTHS);
}

function shares(lines: readonly DetailLine[], pick: (l: DetailLine) => DetailGroup, none: string): ShareRow[] {
  const total = lines.reduce((n, l) => n + l.quantity, 0);
  const groups = new Map<string, { label: string; units: number; tx: Set<string> }>();
  for (const l of lines) {
    const g = pick(l) ?? { key: "-", label: none };
    const row = groups.get(g.key) ?? { label: g.label, units: 0, tx: new Set<string>() };
    row.units += l.quantity;
    row.tx.add(l.transactionId);
    groups.set(g.key, row);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, label: g.label, units: round3(g.units), issues: g.tx.size, share: total > 0 ? Math.round((g.units / total) * 1000) / 10 : 0 }))
    .sort((a, b) => b.units - a.units || b.issues - a.issues || a.label.localeCompare(b.label));
}

/**
 * The detail for the lines in a period. `range` null bounds mean all time:
 * then it runs from the first issue to today. `onHand` is the stock held now
 * per item id, when the viewer may see it.
 */
export function consumptionDetail(
  lines: readonly DetailLine[],
  range: { from: string | null; to: string | null },
  today: string,
  onHand?: ReadonlyMap<string, number>,
): ConsumptionDetail {
  const dates = lines.map((l) => l.date).sort();
  const from = range.from ?? dates[0] ?? today;
  const to = range.to && range.to < today ? range.to : today;
  const days = Math.max(1, daysBetween(from, to));
  // Rates are over at least a month, so a first week (or one busy day) does not read as a yearly flood.
  const rateDays = Math.max(days, MIN_RATE_DAYS);
  const spanMonths = rateDays / AVG_MONTH_DAYS;
  const months = monthsFrom(from, to);
  const index = new Map(months.map((m, i) => [m, i]));
  const monthlyUnits = months.map(() => 0);
  const monthlyTx = months.map(() => new Set<string>());
  for (const l of lines) {
    const i = index.get(monthOf(l.date));
    if (i === undefined) continue;
    monthlyUnits[i] += l.quantity;
    monthlyTx[i]!.add(l.transactionId);
  }
  const issues = new Set(lines.map((l) => l.transactionId)).size;
  const units = round3(lines.reduce((n, l) => n + l.quantity, 0));
  const unitNames = new Set(lines.map((l) => l.item.unit));

  const byItem = new Map<string, { name: string; unit: string; units: number; tx: Set<string>; last: string }>();
  for (const l of lines) {
    const row = byItem.get(l.item.id) ?? { name: l.item.name, unit: l.item.unit, units: 0, tx: new Set<string>(), last: l.date };
    row.units += l.quantity;
    row.tx.add(l.transactionId);
    if (l.date > row.last) row.last = l.date;
    byItem.set(l.item.id, row);
  }
  const items: ItemPace[] = [...byItem.entries()]
    .map(([id, r]) => {
      const perMonth = round1(r.units / spanMonths);
      const held = onHand?.get(id);
      return {
        id,
        name: r.name,
        unit: unitWord(r.unit),
        units: round3(r.units),
        issues: r.tx.size,
        perMonth,
        everyDays: everyDaysOf(rateDays, r.tx.size),
        lastIssued: r.last,
        onHand: held === undefined ? null : round3(held),
        monthsLeft: held === undefined || r.units <= 0 ? null : round1(held / (r.units / spanMonths)),
      };
    })
    .sort((a, b) => b.units - a.units || b.issues - a.issues || a.name.localeCompare(b.name));

  return {
    months,
    monthlyUnits: monthlyUnits.map(round3),
    monthlyIssues: monthlyTx.map((s) => s.size),
    units,
    unit: unitNames.size === 1 ? unitWord([...unitNames][0]!) : null,
    issues,
    perMonth: round1(units / spanMonths),
    everyDays: everyDaysOf(rateDays, issues),
    days,
    rateDays,
    byColour: shares(lines, (l) => (l.colour ? { key: l.colour.toLowerCase(), label: l.colour } : null), "No colour recorded"),
    byDepartment: shares(lines, (l) => l.department, "No department"),
    byPerson: shares(lines.filter((l) => l.person), (l) => l.person, "Not to a person"),
    byMachine: shares(lines.filter((l) => l.machine), (l) => l.machine, "Not for a machine"),
    items,
  };
}

/** Ink colours drawn as themselves; anything else takes a chart colour. */
const INKS: Record<string, string> = {
  black: "var(--foreground)",
  cyan: "#0098d4",
  magenta: "#d0237d",
  yellow: "#e8b800",
  red: "#d93a2b",
  blue: "#2a6fd6",
  green: "#2f9e44",
};

export function inkColour(label: string): string | null {
  return INKS[label.trim().toLowerCase()] ?? null;
}

/** The same as a plain colour, for Excel (which has no theme). */
export function inkHex(label: string): string | null {
  const ink = inkColour(label);
  if (!ink) return null;
  return ink.startsWith("#") ? ink : "#1f2328";
}

/** "every 9 days", "once", or "" for nothing. */
export function paceText(everyDays: number | null, issues: number): string {
  if (issues === 0) return "";
  if (everyDays === null) return "once";
  return everyDays === 1 ? "every day" : `every ${everyDays} days`;
}

/** A unit as a word to count with: "each" and the like read as "units". */
export function unitWord(unit: string | null): string {
  const u = (unit ?? "").trim().toLowerCase();
  return !u || ["each", "ea", "unit", "units", "piece", "pieces", "pcs", "pc"].includes(u) ? "units" : u;
}

/** "about 4.5 months", "under a month", "none left", or "—". */
export function lastsText(monthsLeft: number | null, onHand: number | null): string {
  if (monthsLeft === null || onHand === null) return "—";
  if (onHand <= 0) return "None left";
  if (monthsLeft < 1) return "Under a month";
  return `${monthsLeft.toLocaleString("en-TT", { maximumFractionDigits: 1 })} month${monthsLeft === 1 ? "" : "s"}`;
}
