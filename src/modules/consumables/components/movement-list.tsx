import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Ban, SlidersHorizontal, Undo2 } from "lucide-react";

import Link from "@/src/components/app/link";
import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import { ColourDot } from "@/src/modules/consumables/components/consumables-ui";
import type { MovementRow } from "@/src/modules/consumables/data/get-consumables";
import { MOVEMENT_LABELS, type MovementKind } from "@/src/modules/consumables/lib/consumable-rules";

const ICON: Record<MovementKind, { icon: typeof ArrowUpRight; className: string }> = {
  RECEIVE: { icon: ArrowDownLeft, className: "bg-success-bg text-success" },
  ISSUE: { icon: ArrowUpRight, className: "bg-info-bg text-info" },
  RETURN: { icon: Undo2, className: "bg-success-bg text-success" },
  ADJUST: { icon: SlidersHorizontal, className: "bg-warning-bg text-warning-ink" },
  TRANSFER_OUT: { icon: ArrowLeftRight, className: "bg-muted text-muted-foreground" },
  TRANSFER_IN: { icon: ArrowLeftRight, className: "bg-muted text-muted-foreground" },
  WRITE_OFF: { icon: Ban, className: "bg-destructive-bg text-destructive" },
};

export function MovementIcon({ kind }: { kind: MovementKind }) {
  const { icon: Icon, className } = ICON[kind];
  return (
    <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg", className)} title={MOVEMENT_LABELS[kind]}>
      <Icon aria-hidden className="size-3.5" />
    </span>
  );
}

/** "1 × HP 415A Black to HR colour printer" — one line saying what happened. */
export function movementSentence(row: MovementRow, { withItem = true } = {}) {
  const n = Math.abs(row.quantity);
  const what = withItem ? `${n} × ${row.itemName}` : `${n}`;
  switch (row.kind) {
    case "ISSUE":
      return `${what} to ${row.counterpart ?? "general use"}`;
    case "RECEIVE":
      return `${what} received${row.counterpart ? ` from ${row.counterpart}` : ""}`;
    case "RETURN":
      return `${what} taken back${row.counterpart ? ` from ${row.counterpart}` : ""}`;
    case "ADJUST":
      return `${row.quantity > 0 ? "+" : "−"}${what} count corrected${row.reason ? ` (${row.reason.toLowerCase()})` : ""}`;
    case "WRITE_OFF":
      return `${what} written off${row.reason ? ` (${row.reason.toLowerCase()})` : ""}`;
    case "TRANSFER_OUT":
      return `${what} moved out of ${row.storeName}`;
    case "TRANSFER_IN":
      return `${what} moved into ${row.storeName}`;
  }
}

/** Short movement feed for side cards. */
export function MovementList({ rows, compact = false, withItem = true }: { rows: MovementRow[]; compact?: boolean; withItem?: boolean }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No movements yet.</p>;
  return (
    <ul className="divide-y divide-border">
      {rows.map((row) => (
        <li key={row.id} className="flex items-start gap-2.5 py-2.5 text-sm">
          <MovementIcon kind={row.kind} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5">
              {withItem ? <ColourDot colour={row.colour} /> : null}
              <Link href={`/assets/consumables/${row.itemId}`} className="truncate font-medium hover:underline">
                {movementSentence(row, { withItem })}
              </Link>
            </p>
            <p className="text-xs text-muted-foreground">
              {[
                compact ? null : row.storeName,
                row.byName ? `by ${row.byName}` : null,
                formatDisplayDate(row.occurredAt),
                row.meterReading !== null ? `page count ${row.meterReading.toLocaleString()}` : null,
                row.reference ? `ref ${row.reference}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {!compact && row.note ? <p className="mt-0.5 text-xs text-muted-foreground">“{row.note}”</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
