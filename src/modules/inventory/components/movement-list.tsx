import Link from "@/src/components/app/link";
import { formatDisplayDate } from "@/src/lib/format";
import { money } from "@/src/modules/inventory/components/inventory-ui";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";

export type MovementRow = {
  id: string;
  transactionId: string;
  number: string;
  label: string;
  occurredAt: Date;
  quantity: number;
  /** +1 into stock, -1 out of stock, 0 moved within stock or held back. */
  sign: number;
  from: string | null;
  to: string | null;
  toWhom: string | null;
  reason: string | null;
  unitCost: number | null;
};

/** An item's stock movements, newest first. */
export function MovementList({ rows, unit, showCost = false, compact = false }: { rows: MovementRow[]; unit: { name: string; plural: string | null }; showCost?: boolean; compact?: boolean }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No movements yet.</p>;
  return (
    <ul className="divide-y divide-border text-sm">
      {rows.map((m) => {
        const where = m.from && m.to ? `${m.from} → ${m.to}` : (m.to ?? m.from);
        return (
          <li key={m.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="font-medium">
                <Link href={`/assets/inventory/movements/${m.transactionId}`} className="hover:underline">
                  {m.label}
                </Link>
                {m.toWhom ? <span className="font-normal"> to {m.toWhom}</span> : null}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {[formatDisplayDate(m.occurredAt), m.number, compact ? null : where, compact ? null : m.reason].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <p className={m.sign > 0 ? "font-semibold text-success" : m.sign < 0 ? "font-semibold text-destructive" : "font-semibold"}>
                {m.sign > 0 ? "+" : m.sign < 0 ? "−" : ""}
                {quantityLabel(m.quantity, unit)}
              </p>
              {showCost && m.unitCost !== null ? <p className="text-xs text-muted-foreground">{money(m.unitCost)} each</p> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
