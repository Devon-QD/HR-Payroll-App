/** Why an asset is no longer used, what happened to it, and how long each kind lasts. Pure. */
import type { AssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";

export const DISPOSAL_REASONS = ["TOO_OLD", "DAMAGED", "TOO_SLOW", "LOST", "STOLEN", "OTHER"] as const;
export type DisposalReason = (typeof DISPOSAL_REASONS)[number];
export const DISPOSAL_REASON_LABELS: Record<DisposalReason, string> = {
  TOO_OLD: "Too old",
  DAMAGED: "Damaged",
  TOO_SLOW: "Too slow",
  LOST: "Lost",
  STOLEN: "Stolen",
  OTHER: "Other",
};

export const DISPOSAL_OUTCOMES = ["THROWN_AWAY", "SOLD", "GIVEN_AWAY", "PARTS", "STORED", "SUPPLIER"] as const;
export type DisposalOutcome = (typeof DISPOSAL_OUTCOMES)[number];
export const DISPOSAL_OUTCOME_LABELS: Record<DisposalOutcome, string> = {
  THROWN_AWAY: "Thrown away or recycled",
  SOLD: "Sold",
  GIVEN_AWAY: "Given away",
  PARTS: "Kept for parts",
  STORED: "Still in storage",
  SUPPLIER: "Sent back to the supplier",
};

export function isDisposalReason(v: string | null | undefined): v is DisposalReason {
  return (DISPOSAL_REASONS as readonly string[]).includes(v ?? "");
}
export function isDisposalOutcome(v: string | null | undefined): v is DisposalOutcome {
  return (DISPOSAL_OUTCOMES as readonly string[]).includes(v ?? "");
}

/** Lost and stolen are their own status; every other reason means retired. */
export function statusForReason(reason: DisposalReason): AssetDisposalStatus {
  return reason === "LOST" || reason === "STOLEN" ? reason : "RETIRED";
}

export type DisposalDetails = { reason: DisposalReason; outcome: DisposalOutcome | null; proceeds: string | null; note: string | null };

/** Checks what the form sent. Lost, stolen and Other need a few words, since the list alone does not explain them. */
export function readDisposal(raw: { reason: string | null; outcome: string | null; proceeds: string | null; note: string | null }): { ok: true; value: DisposalDetails } | { ok: false; message: string } {
  if (!isDisposalReason(raw.reason)) return { ok: false, message: "Choose why it is no longer used." };
  const gone = statusForReason(raw.reason) !== "RETIRED";
  const note = raw.note?.trim() || null;
  if ((gone || raw.reason === "OTHER") && (note?.length ?? 0) < 3) return { ok: false, message: "Add a short note saying what happened." };
  if (gone) return { ok: true, value: { reason: raw.reason, outcome: null, proceeds: null, note } };
  if (!isDisposalOutcome(raw.outcome)) return { ok: false, message: "Choose what happened to it." };
  const typed = raw.outcome === "SOLD" ? (raw.proceeds ?? "").replace(/[,$\s]/g, "") : "";
  if (typed && !/^\d{1,12}(\.\d{1,2})?$/.test(typed)) return { ok: false, message: "Enter the money received as an amount, such as 250.00." };
  return { ok: true, value: { reason: raw.reason, outcome: raw.outcome, proceeds: typed || null, note } };
}

/** An average of fewer than this many says little, so none is shown. */
export const LIFETIME_MIN = 3;
/** "Likely next" looks this many months ahead. */
export const LIKELY_NEXT_MONTHS = 6;

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const MONTH = 365.25 / 12;

/** "4 years 2 months", "7 months", "under a month". */
export function ageText(days: number): string {
  const months = Math.round(days / MONTH);
  if (months < 1) return "under a month";
  const [y, m] = [Math.floor(months / 12), months % 12];
  return [y ? `${y} year${y === 1 ? "" : "s"}` : null, m ? `${m} month${m === 1 ? "" : "s"}` : null].filter(Boolean).join(" ");
}

export function daysInUse(start: string | null, end: string | null): number | null {
  if (!start || !end) return null;
  const days = day(end) - day(start);
  // An end before the start is a typing mistake, not a lifetime.
  return days >= 0 ? days : null;
}

type Group = { key: string; label: string };
export type EndedAsset = { id: string; label: string; kind: Group; department: Group | null; status: AssetDisposalStatus; start: string | null; end: string | null; reason: DisposalReason | null; proceeds: number | null; currency: string };
export type CurrentAsset = { id: string; label: string; kind: Group; department: Group | null; holder: string | null; start: string | null };

export type LifetimeRow = Group & { retired: number; /** Those with both dates. */ counted: number; averageDays: number | null; shortestDays: number | null; longestDays: number | null; reason: DisposalReason | null; inUse: number };
export type LikelyNextRow = { id: string; label: string; kind: string; department: string | null; holder: string | null; ageDays: number; usualDays: number; dueOn: string };
export type Lifetimes = {
  kinds: LifetimeRow[];
  departments: LifetimeRow[];
  reasons: { key: DisposalReason | "-"; label: string; count: number }[];
  next: LikelyNextRow[];
  totals: { retired: number; lost: number; stolen: number; /** Retired, but the start or end date is not recorded. */ retiredNoDate: number; /** In use with no start date, so never listed as likely next. */ inUseNoDate: number; proceeds: { currency: string; amount: number }[] };
};

/** Lost and stolen are counted, but say nothing about how long a kind lasts. */
export function lifetimes(ended: readonly EndedAsset[], current: readonly CurrentAsset[], today: string): Lifetimes {
  const retired = ended.filter((a) => a.status === "RETIRED");
  const table = (of: (a: { kind: Group; department: Group | null }) => Group) => {
    type Row = { group: Group; days: number[]; retired: number; reasons: Map<DisposalReason, number>; inUse: number };
    const rows = new Map<string, Row>();
    const row = (group: Group) => {
      const r: Row = rows.get(group.key) ?? { group, days: [], retired: 0, reasons: new Map(), inUse: 0 };
      rows.set(group.key, r);
      return r;
    };
    for (const a of retired) {
      const r = row(of(a));
      r.retired += 1;
      const days = daysInUse(a.start, a.end);
      if (days !== null) r.days.push(days);
      if (a.reason) r.reasons.set(a.reason, (r.reasons.get(a.reason) ?? 0) + 1);
    }
    for (const a of current) {
      const r = rows.get(of(a).key);
      if (r) r.inUse += 1;
    }
    return [...rows.values()].map(({ group, days, retired: n, reasons, inUse }): LifetimeRow => {
      const enough = days.length >= LIFETIME_MIN;
      return {
        ...group,
        retired: n,
        counted: days.length,
        averageDays: enough ? Math.round(days.reduce((sum, d) => sum + d, 0) / days.length) : null,
        shortestDays: enough ? Math.min(...days) : null,
        longestDays: enough ? Math.max(...days) : null,
        reason: [...reasons].sort((a, b) => b[1] - a[1] || DISPOSAL_REASONS.indexOf(a[0]) - DISPOSAL_REASONS.indexOf(b[0]))[0]?.[0] ?? null,
        inUse,
      };
    });
  };
  const fastest = (a: LifetimeRow, b: LifetimeRow) => (a.averageDays ?? Infinity) - (b.averageDays ?? Infinity) || b.retired - a.retired || a.label.localeCompare(b.label);
  const kinds = table((a) => a.kind).sort((a, b) => b.retired - a.retired || a.label.localeCompare(b.label));
  const usual = new Map(kinds.filter((k) => k.averageDays !== null).map((k) => [k.key, k.averageDays!]));
  const next = current
    .flatMap((a): LikelyNextRow[] => {
      const usualDays = usual.get(a.kind.key);
      const ageDays = daysInUse(a.start, today);
      if (!usualDays || ageDays === null || ageDays < usualDays - LIKELY_NEXT_MONTHS * MONTH) return [];
      return [{ id: a.id, label: a.label, kind: a.kind.label, department: a.department?.label ?? null, holder: a.holder, ageDays, usualDays, dueOn: new Date((day(a.start!) + usualDays) * 86_400_000).toISOString().slice(0, 10) }];
    })
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.label.localeCompare(b.label));
  const reasons = new Map<DisposalReason | "-", number>();
  for (const a of ended) {
    const key = a.reason ?? "-";
    reasons.set(key, (reasons.get(key) ?? 0) + 1);
  }
  const proceeds = new Map<string, number>();
  for (const a of ended) if (a.proceeds) proceeds.set(a.currency, (proceeds.get(a.currency) ?? 0) + a.proceeds);
  return {
    kinds,
    departments: table((a) => a.department ?? { key: "-", label: "No department" }).sort(fastest),
    reasons: [...reasons].map(([key, count]) => ({ key, label: key === "-" ? "Not recorded" : DISPOSAL_REASON_LABELS[key], count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    next,
    totals: {
      retired: retired.length,
      lost: ended.filter((a) => a.status === "LOST").length,
      stolen: ended.filter((a) => a.status === "STOLEN").length,
      retiredNoDate: retired.filter((a) => daysInUse(a.start, a.end) === null).length,
      inUseNoDate: current.filter((a) => !a.start).length,
      proceeds: [...proceeds].map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 })),
    },
  };
}
