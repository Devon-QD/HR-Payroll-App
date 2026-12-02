import {
  CalendarDays,
  HeartPulse,
  Palmtree,
  UserRound,
  type LucideIcon,
} from "lucide-react";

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

/**
 * One leave type's balance for the current contract year: a big "days left"
 * figure, a usage bar in the theme colour (taken · reserved · left) and one
 * compact stat row. Each figure appears once.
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
  available: number;
  /** This year's grant; null when the contract has no year grant. */
  entitlement: number | null;
  reserved: number;
  taken: number;
  entitlementNote?: string;
  reservedNote?: string;
  /** Rolled-over / carried-forward line, shown as a small chip. */
  extra?: { label: string; value: number; hint?: string };
  footnote?: string;
  highlight?: boolean;
}) {
  const Icon = KIND_ICON[kind];
  const total =
    entitlement != null && entitlement > 0
      ? Math.max(entitlement + (extra?.value ?? 0), taken + reserved + available)
      : taken + reserved + available;
  const availablePct = pct(available, total);
  const reservedPct = pct(reserved, total);

  return (
    <article
      data-slot="leave-balance-card"
      className={cn(
        "flex flex-col rounded-xl border border-border bg-card p-5",
        highlight && "border-warning/50 bg-warning/5",
      )}
    >
      <header className="flex items-center gap-3">
        <span
          aria-hidden
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
        >
          <Icon className="size-[18px]" />
        </span>
        <h3 className="min-w-0 truncate text-sm font-semibold">{name}</h3>
      </header>

      <div className="mt-4 flex items-baseline gap-1.5">
        <span
          className={cn(
            "text-4xl leading-none font-semibold tracking-tight tabular-nums",
            highlight ? "text-warning-foreground" : "text-heading",
          )}
        >
          {formatQuantity(available)}
        </span>
        <span className="text-sm text-muted-foreground">
          {available === 1 ? "day left" : "days left"}
          {entitlement != null && Number.isFinite(entitlement)
            ? ` of ${formatQuantity(total)}`
            : ""}
        </span>
      </div>

      {/* Fills with what is left; reserved days follow in a lighter shade
          and the empty track is what has been taken. */}
      <div
        className="mt-3 flex h-2 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${formatQuantity(available)} left, ${formatQuantity(reserved)} reserved, ${formatQuantity(taken)} taken`}
      >
        <span className="h-full bg-primary" style={{ width: `${availablePct}%` }} />
        <span
          className="h-full bg-primary/35"
          style={{ width: `${reservedPct}%` }}
        />
      </div>

      <dl className="mt-4 grid grid-cols-3 divide-x divide-border text-center [&>div]:min-w-0">
        <div className="px-1">
          <dt className="text-[11px] text-muted-foreground">Allowance</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums">
            {entitlement != null && Number.isFinite(entitlement)
              ? formatQuantity(entitlement)
              : "—"}
          </dd>
        </div>
        <div className="px-1">
          <dt className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-primary/35" />
            Reserved
          </dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums">
            {formatQuantity(reserved)}
          </dd>
        </div>
        <div className="px-1">
          <dt className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-muted-foreground/30" />
            Taken
          </dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums">
            {formatQuantity(taken)}
          </dd>
        </div>
      </dl>

      {extra ? (
        <p className="mt-4 rounded-lg bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground tabular-nums">
            +{formatQuantity(extra.value)}
          </span>{" "}
          {extra.label}
          {extra.hint ? ` · ${extra.hint}` : ""}
        </p>
      ) : null}

      {[entitlementNote, reservedNote, footnote].some(Boolean) ? (
        <p className="mt-auto pt-4 text-xs leading-snug text-muted-foreground">
          {[entitlementNote, reservedNote, footnote].filter(Boolean).join(" · ")}
        </p>
      ) : null}
    </article>
  );
}
