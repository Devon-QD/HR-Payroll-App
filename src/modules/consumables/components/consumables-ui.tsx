import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  COLOUR_LABELS,
  COLOUR_SWATCH,
  coverLabel,
  coverTone,
  levelBar,
  parseColour,
  STOCK_STATUS_LABELS,
  type StockLevels,
  type StockStatus,
} from "@/src/modules/consumables/lib/consumable-rules";

/** Small round swatch for toner and ink colours; nothing for items without one. */
export function ColourDot({ colour, className }: { colour: string | null | undefined; className?: string }) {
  const c = parseColour(colour);
  if (!c) return null;
  return (
    <span
      role="img"
      aria-label={COLOUR_LABELS[c]}
      title={COLOUR_LABELS[c]}
      className={cn("inline-block size-2.5 shrink-0 rounded-full ring-1 ring-black/10", className)}
      style={{ background: COLOUR_SWATCH[c] }}
    />
  );
}

const STATUS_VARIANT: Record<StockStatus, "destructive" | "warning" | "info" | "success" | "secondary"> = {
  out: "destructive",
  low: "warning",
  reorder: "info",
  ok: "success",
  over: "secondary",
  untracked: "secondary",
};

export function StockStatusBadge({ status, vendorSupplied }: { status: StockStatus; vendorSupplied?: boolean }) {
  if (vendorSupplied) return <Badge variant="secondary">Vendor supplied</Badge>;
  return <Badge variant={STATUS_VARIANT[status]}>{STOCK_STATUS_LABELS[status]}</Badge>;
}

const FILL: Record<StockStatus, string> = {
  out: "bg-destructive",
  low: "bg-warning",
  reorder: "bg-info",
  ok: "bg-success",
  over: "bg-muted-foreground",
  untracked: "bg-muted-foreground/60",
};

/**
 * Stock against its levels: the fill is what is on hand, the red tick the
 * low level, the amber tick the reorder point; the end of the bar is the maximum.
 */
export function LevelBar({
  onHand,
  levels,
  status,
  className,
}: {
  onHand: number;
  levels: StockLevels | null;
  status: StockStatus;
  className?: string;
}) {
  const bar = levelBar(onHand, levels);
  return (
    <div
      className={cn("relative h-2 min-w-24 rounded-full bg-muted", className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={bar.top}
      aria-valuenow={Math.max(0, onHand)}
      aria-label={`${onHand} on hand${levels?.maxLevel ? ` of ${levels.maxLevel}` : ""}`}
    >
      <span className={cn("absolute inset-y-0 left-0 rounded-full", FILL[status])} style={{ width: `${bar.fill * 100}%` }} />
      {bar.low !== null ? (
        <span aria-hidden className="absolute -top-1 h-4 w-0.5 rounded bg-destructive" style={{ left: `calc(${bar.low * 100}% - 1px)` }} />
      ) : null}
      {bar.reorder !== null ? (
        <span aria-hidden className="absolute -top-1 h-4 w-0.5 rounded bg-warning" style={{ left: `calc(${bar.reorder * 100}% - 1px)` }} />
      ) : null}
    </div>
  );
}

export function LevelLegend() {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-0.5 rounded bg-destructive" /> Low level (alert)
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-0.5 rounded bg-warning" /> Reorder point
      </span>
      <span>End of the bar is the maximum</span>
    </p>
  );
}

const COVER_VARIANT = { danger: "destructive", warning: "warning", success: "success", neutral: "secondary" } as const;

export function CoverBadge({ days, leadTimeDays }: { days: number | null; leadTimeDays?: number | null }) {
  return <Badge variant={COVER_VARIANT[coverTone(days, leadTimeDays ?? 7)]}>{coverLabel(days)}</Badge>;
}

export function ItemName({
  name,
  colour,
  sub,
  className,
}: {
  name: string;
  colour?: string | null;
  sub?: string | null;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 flex-col", className)}>
      <span className="flex items-center gap-1.5 font-medium text-foreground">
        <ColourDot colour={colour} />
        <span className="truncate">{name}</span>
      </span>
      {sub ? <span className="truncate text-xs text-muted-foreground">{sub}</span> : null}
    </span>
  );
}

const money = new Intl.NumberFormat("en-TT", { style: "currency", currency: "TTD", maximumFractionDigits: 2 });
const moneyShort = new Intl.NumberFormat("en-TT", { style: "currency", currency: "TTD", maximumFractionDigits: 0 });

export function formatMoney(value: number | null | undefined, short = false): string {
  if (value === null || value === undefined) return "—";
  return (short ? moneyShort : money).format(value);
}
