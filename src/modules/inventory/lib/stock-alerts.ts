import { quantityLabel, type Levels, type StockStatus } from "@/src/modules/inventory/lib/levels";

/** The levels that need someone to order: worst first. */
export type StockAlertLevel = "out" | "critical" | "reorder";

export type StockAlert = { level: StockAlertLevel; title: string; message: string };

const TITLE: Record<StockAlertLevel, string> = { out: "Out of stock", critical: "Critically low", reorder: "Time to reorder" };

/**
 * What to tell people about one item's stock, or null when it is fine.
 * "Getting low" (the early warning) shows on the register only; it never alerts.
 * Used by the bell and email (notify-stock-levels) and by Home's Needs you.
 */
export function stockAlertOf(row: {
  name: string;
  available: number;
  stock: StockStatus;
  levels: Levels | null;
  suggested: number | null;
  /** Low for how fast it is used, not against a level somebody typed. */
  lowByUse?: boolean;
  /** Enough is ordered already. */
  onTheWay?: boolean;
  unit: { name: string; plural: string | null };
}): StockAlert | null {
  if (row.stock !== "out" && row.stock !== "critical" && row.stock !== "reorder") return null;
  // Its stock levels can turn alerts off (the register still shows the status).
  if (row.levels && !row.levels.alertsOn) return null;
  // Low by its use alone shows on the lists; only a typed reorder point sends an alert.
  if (row.lowByUse) return null;
  // Ordered already: nothing left to do until it arrives.
  if (row.onTheWay) return null;
  const level: StockAlertLevel = row.stock;
  const parts = [
    level === "out" ? "None available" : `${quantityLabel(row.available, row.unit)} available`,
    row.levels?.reorderAt != null ? `reorder at ${row.levels.reorderAt.toLocaleString("en-TT")}` : null,
    row.suggested && row.suggested > 0 ? `order about ${quantityLabel(row.suggested, row.unit)}` : null,
  ].filter(Boolean);
  const message = parts.join(" · ");
  return { level, title: `${TITLE[level]}: ${row.name}`, message: message.charAt(0).toUpperCase() + message.slice(1) + "." };
}
