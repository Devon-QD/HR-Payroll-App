import { quantityLabel, type StockStatus } from "@/src/modules/inventory/lib/levels";
import type { OrderAdvice } from "@/src/modules/inventory/lib/order-suggestion";

/** Ordering low stock: what the overview says, and the requisition it starts. */

export type ReorderRow = {
  id: string;
  name: string;
  available: number;
  stock: StockStatus;
  suggested: number | null;
  unit: { name: string; plural: string | null };
  levels: { reorderAt: number | null } | null;
  /** The sum behind the amount. */
  advice?: Pick<OrderAdvice, "why" | "countFirst"> | null;
};

/** "None left · reorder at 5 · suggest 10". */
export function reorderDetail(row: ReorderRow): string {
  return [
    row.available <= 0 ? "None left" : `${quantityLabel(row.available, row.unit)} left`,
    row.levels?.reorderAt != null ? `reorder at ${row.levels.reorderAt}` : null,
    row.suggested ? `suggest ${row.suggested}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A new requisition for these items; the person checks it before a number is issued. */
export function reorderHref(typeId: string, items: readonly Pick<ReorderRow, "id">[]): string {
  return `/registry/new?${new URLSearchParams({ type: typeId, reorder: items.map((item) => item.id).join(",") })}`;
}

export function reorderIds(value: string | undefined): string[] {
  return [...new Set((value ?? "").split(",").map((id) => id.trim()).filter(Boolean))].slice(0, 50);
}

/** Subject and description of that requisition. Null when none of the items is found. */
export function reorderText(items: readonly ReorderRow[]): { subject: string; description: string } | null {
  if (items.length === 0) return null;
  const subject = items.length === 1 ? `Reorder ${items[0]!.name}` : `Reorder ${items.length} stock items`;
  const lines = items.map((item) => `${item.name}: ${item.suggested ? quantityLabel(item.suggested, item.unit) : "amount to be decided"}`);
  return { subject: subject.slice(0, 300), description: lines.join("\n").slice(0, 8000) };
}
