import {
  CalendarDays,
  HeartPulse,
  Palmtree,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type LeaveBalanceKind = "vacation" | "sick" | "personal" | "other";

const KIND_ICON: Record<LeaveBalanceKind, LucideIcon> = {
  vacation: Palmtree,
  sick: HeartPulse,
  personal: UserRound,
  other: CalendarDays,
};

function formatQuantity(value: number): string {
  return new Intl.NumberFormat("en-TT", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

function pct(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return 0;
  return Math.max(0, Math.min(100, (part / whole) * 100));
}

function days(value: number): string {
  return `${formatQuantity(value)} ${value === 1 ? "day" : "days"}`;
}

/** The section that holds the meters: one calm card, one row per leave type. */
export function LeaveBalanceMeters({ children }: { children: ReactNode }) {
  return (
    <div
      className="divide-y divide-border rounded-xl border border-border bg-card"
      data-slot="leave-balance-meters"
    >
      {children}
    </div>
  );
}

/**
 * One leave type as a fill meter: the bar starts full at the year's
 * allowance and drains as days are taken. Days booked but not yet taken
 * are the lighter end of the fill (still yours, already spoken for).
 */
export function LeaveBalanceCard({
  name,
  kind,
  available,
  entitlement,
  reserved,
  taken,
  entitlementNote,
  reservedNote,
  extra,
  footnote,
  highlight = false,
}: {
  name: string;
  kind: LeaveBalanceKind;
  /** Days still free this year (booked days already taken off). */
  available: number;
  /** This year's grant; null when the contract has no year grant. */
  entitlement: number | null;
  reserved: number;
  taken: number;
  entitlementNote?: string;
  reservedNote?: string;
  /** Rolled-over / carried-forward days (already inside `available`). */
  extra?: { label: string; value: number; hint?: string };
  footnote?: string;
  highlight?: boolean;
}) {
  const Icon = KIND_ICON[kind];
  // The full bar is everything this year could hold: the grant plus any
  // roll-over, or what has been used plus what is left.
  const total = Math.max(
    (entitlement ?? 0) + (extra?.value ?? 0),
    taken + reserved + available,
  );
  const freePct = pct(available, total);
  const reservedPct = pct(reserved, total);
  const notes = [
    extra
      ? `+${formatQuantity(extra.value)} ${extra.label}${extra.hint ? ` (${extra.hint})` : ""}`
      : null,
    entitlementNote,
    reservedNote,
    footnote,
  ].filter(Boolean);

  return (
    <article
      data-slot="leave-balance-meter"
      className={cn("px-5 py-4", highlight && "bg-warning/5")}
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
        >
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{name}</h3>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatQuantity(taken)} taken
            {reserved > 0 ? ` · ${formatQuantity(reserved)} booked` : ""}
            {entitlement != null && Number.isFinite(entitlement)
              ? ` · ${days(entitlement)} a year`
              : ""}
          </p>
        </div>
        <p className="shrink-0 text-right">
          <span
            className={cn(
              "text-2xl leading-none font-semibold tracking-tight tabular-nums",
              highlight ? "text-warning-foreground" : "text-heading",
            )}
          >
            {formatQuantity(available)}
          </span>
          <span className="text-sm text-muted-foreground tabular-nums">
            {" "}
            / {formatQuantity(total)}
          </span>
          <span className="block text-[11px] text-muted-foreground">
            {available === 1 ? "day left" : "days left"}
          </span>
        </p>
      </div>

      {/* Fill meter: full at the start of the year, drains as leave is taken. */}
      <div
        className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={available}
        aria-label={`${name}: ${formatQuantity(available)} of ${formatQuantity(total)} days left, ${formatQuantity(taken)} taken, ${formatQuantity(reserved)} booked`}
      >
        <span
          className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out"
          style={{ width: `${freePct}%` }}
        />
        {reservedPct > 0 ? (
          <span
            className="-ml-1 h-full rounded-r-full bg-primary/35 pl-1 transition-[width] duration-700 ease-out"
            style={{ width: `calc(${reservedPct}% + 0.25rem)` }}
            title={`${days(reserved)} booked`}
          />
        ) : null}
      </div>

      {notes.length > 0 ? (
        <p className="mt-2 text-xs leading-snug text-muted-foreground">
          {notes.join(" · ")}
        </p>
      ) : null}
    </article>
  );
}
