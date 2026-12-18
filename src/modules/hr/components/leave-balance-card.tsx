import {
  CalendarDays,
  Lock,
  HeartPulse,
  Palmtree,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import type { LeaveYouCanTakeItem } from "@/src/modules/hr/lib/leave-rules";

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
  canTake,
  forSomeoneElse = false,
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
  /**
   * Leave rules for today: days that can be taken now, days not open yet
   * (waiting period, shown locked on the bar with the day they open), or
   * closed (first-months personal leave that ended).
   */
  canTake?: LeaveYouCanTakeItem;
  /** Worded for HR or a manager looking at someone else. */
  forSomeoneElse?: boolean;
  highlight?: boolean;
}) {
  const Icon = KIND_ICON[kind];
  // The full bar is everything this year could hold: the grant plus any
  // roll-over, or what has been used plus what is left.
  const total = Math.max(
    (entitlement ?? 0) + (extra?.value ?? 0),
    taken + reserved + available,
  );
  const free = Math.max(0, available);
  // Not open yet: the whole balance while the wait runs, else this year's
  // allowance that opens later (each-year wait).
  const lockedDays = canTake
    ? canTake.closedOn
      ? 0
      : canTake.opensOn
        ? free
        : Math.min(free, canTake.moreLater?.days ?? 0)
    : 0;
  const closed = Boolean(canTake?.closedOn);
  const freePct = pct(closed ? 0 : free - lockedDays, total);
  const lockedPct = pct(closed ? free : lockedDays, total);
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
          <span className="block text-xs text-muted-foreground">
            {available === 1 ? "day left" : "days left"}
          </span>
        </p>
      </div>

      {/* Fill meter: full at the start of the year, drains as leave is taken.
          Days not open yet are striped, after the days that can be taken now. */}
      <div
        className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={available}
        aria-label={`${name}: ${formatQuantity(available)} of ${formatQuantity(total)} days left, ${formatQuantity(taken)} taken, ${formatQuantity(reserved)} booked${
          lockedDays > 0 ? `, ${formatQuantity(lockedDays)} not open yet` : ""
        }`}
      >
        {freePct > 0 ? (
          <span
            className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out"
            style={{ width: `${freePct}%` }}
          />
        ) : null}
        {reservedPct > 0 ? (
          <span
            className="h-full rounded-full bg-primary/35 transition-[width] duration-700 ease-out"
            style={{ width: `${reservedPct}%` }}
            title={`${days(reserved)} booked`}
          />
        ) : null}
        {lockedPct > 0 ? (
          <span
            className="h-full rounded-full border border-border bg-[repeating-linear-gradient(135deg,var(--color-border-strong)_0_3px,transparent_3px_7px)] transition-[width] duration-700 ease-out"
            style={{ width: `${lockedPct}%` }}
            title={closed ? "Can no longer be taken" : `${days(lockedDays)} not open yet`}
            data-testid="leave-balance-locked"
          />
        ) : null}
      </div>

      {canTake ? (
        <AvailabilityLine
          item={canTake}
          lockedDays={lockedDays}
          forSomeoneElse={forSomeoneElse}
        />
      ) : null}

      {notes.length > 0 ? (
        <p className="mt-2 text-xs leading-snug text-muted-foreground">
          {notes.join(" · ")}
        </p>
      ) : null}
    </article>
  );
}

/** The line under the bar: what can be taken now, and what is not open yet. */
function AvailabilityLine({
  item,
  lockedDays,
  forSomeoneElse,
}: {
  item: LeaveYouCanTakeItem;
  lockedDays: number;
  forSomeoneElse: boolean;
}) {
  const you = forSomeoneElse ? "they can" : "you can";
  if (item.closedOn) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="leave-balance-status">
        <Lock className="size-3.5 shrink-0" aria-hidden />
        Only in the first months of a contract, up to {formatDisplayDate(item.closedOn)}. Vacation leave is used now.
      </p>
    );
  }
  if (item.opensOn) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="leave-balance-status">
        <Lock className="size-3.5 shrink-0" aria-hidden />
        Not open yet · {lockedDays > 0 ? `all ${formatQuantity(lockedDays)} ` : ""}can be taken from{" "}
        {formatDisplayDate(item.opensOn)}
        {item.daysUntilOpen != null ? `, in ${days(item.daysUntilOpen)}` : ""}
      </p>
    );
  }
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground" data-testid="leave-balance-status">
      {item.canApplyFor > 0 ? (
        <span className="font-medium text-success">
          {days(item.canApplyFor)} {you} take now
        </span>
      ) : (
        <span>None left to take this year</span>
      )}
      {item.limitedByVacation ? <span>(limited by vacation left)</span> : null}
      {item.availableUntil ? <span>· until {formatDisplayDate(item.availableUntil)}</span> : null}
      {item.moreLater ? (
        <span className="inline-flex items-center gap-1">
          ·
          <Lock className="size-3.5" aria-hidden />
          {days(item.moreLater.days)} more from {formatDisplayDate(item.moreLater.on)}
        </span>
      ) : null}
    </p>
  );
}
