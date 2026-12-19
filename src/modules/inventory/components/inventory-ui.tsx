import { Package } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";
import { levelBar, STOCK_STATUS_LABELS, type Levels, type StockStatus } from "@/src/modules/inventory/lib/levels";

const STATUS_VARIANT: Record<StockStatus, "destructive" | "warning" | "info" | "success" | "secondary"> = {
  out: "destructive",
  critical: "destructive",
  reorder: "warning",
  early: "info",
  ok: "success",
  over: "secondary",
  untracked: "secondary",
};

export const STATUS_CHIP_TONE = { out: "danger", critical: "danger", reorder: "warning", early: "warning", ok: "success", over: "neutral", untracked: "neutral" } as const;

export function StockStatusBadge({ status, className }: { status: StockStatus; className?: string }) {
  return (
    <Badge variant={STATUS_VARIANT[status]} className={className}>
      {STOCK_STATUS_LABELS[status]}
    </Badge>
  );
}

const FILL: Record<StockStatus, string> = {
  out: "bg-destructive",
  critical: "bg-destructive",
  reorder: "bg-warning",
  early: "bg-info",
  ok: "bg-success",
  over: "bg-muted-foreground",
  untracked: "bg-muted-foreground/60",
};
const MARK: Record<"critical" | "reorder" | "early", string> = { critical: "bg-destructive", reorder: "bg-warning", early: "bg-info" };

/**
 * What is available against the levels: the fill is the stock, the ticks
 * the critical (red), reorder (amber) and early warning (blue) levels; the
 * end of the bar is the maximum.
 */
export function LevelBar({ available, levels, status, className }: { available: number; levels: Levels | null; status: StockStatus; className?: string }) {
  const bar = levelBar(available, levels);
  return (
    <div
      className={cn("relative h-2 min-w-20 rounded-full bg-muted", className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={bar.top}
      aria-valuenow={Math.max(0, available)}
      aria-label={`${available} available${levels?.maxLevel ? ` of a maximum of ${levels.maxLevel}` : ""}`}
    >
      <span className={cn("absolute inset-y-0 left-0 rounded-full", FILL[status])} style={{ width: `${bar.fill * 100}%` }} />
      {bar.marks.map((m) => (
        <span key={m.kind} aria-hidden className={cn("absolute -top-1 h-4 w-0.5 rounded", MARK[m.kind])} style={{ left: `calc(${m.at * 100}% - 1px)` }} />
      ))}
    </div>
  );
}

export function LevelLegend({ className }: { className?: string }) {
  return (
    <p className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-0.5 rounded bg-destructive" /> Critical
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-0.5 rounded bg-warning" /> Reorder point
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-0.5 rounded bg-info" /> Early warning
      </span>
      <span>End of the bar: the maximum</span>
    </p>
  );
}

/** The item's photo, or a quiet package icon. */
export function ItemThumb({ itemId, photoFileId, name, size = "md" }: { itemId: string; photoFileId: string | null; name: string; size?: "sm" | "md" | "lg" }) {
  const box = size === "sm" ? "size-8" : size === "lg" ? "size-20" : "size-10";
  if (!photoFileId) {
    return (
      <span className={cn("inline-flex shrink-0 items-center justify-center rounded-lg bg-tint text-primary", box)} aria-hidden>
        <Package className={size === "lg" ? "size-8" : "size-4"} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- private file behind a permission check, not a static asset
    <img
      src={`/assets/inventory/items/${itemId}/files/${photoFileId}`}
      alt={`Photo of ${name}`}
      className={cn("shrink-0 rounded-lg border border-border bg-card object-cover", box)}
      loading="lazy"
    />
  );
}

/** "TTD 1,234.00", the app's money format. */
export function money(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return formatMoney(value, { fallback: "—" });
}

/** The day a movement happened, in the app's time zone (an 8 pm entry in Trinidad is still that day). */
export function movementDay(at: Date): string {
  return formatDisplayDate(isoDateInTimeZone(at));
}
