import "server-only";

import { getRegister } from "@/src/modules/inventory/data/get-inventory";
import { STATUS_ORDER } from "@/src/modules/inventory/lib/levels";
import { stockAlertOf, type StockAlertLevel } from "@/src/modules/inventory/lib/stock-alerts";

export type HomeStockAlert = { itemId: string; name: string; level: StockAlertLevel; title: string; message: string };

/**
 * Stock that needs ordering, worst first, for Home's Needs you. Worked out
 * from the ledger each time, so receiving stock clears it at once.
 */
export async function loadHomeStockAlerts(organizationId: string): Promise<HomeStockAlert[]> {
  const { rows } = await getRegister(organizationId);
  return rows
    .map((row) => ({ row, alert: stockAlertOf(row) }))
    .filter((a): a is { row: (typeof rows)[number]; alert: NonNullable<ReturnType<typeof stockAlertOf>> } => a.alert !== null)
    .sort((a, b) => STATUS_ORDER.indexOf(a.row.stock) - STATUS_ORDER.indexOf(b.row.stock) || a.row.name.localeCompare(b.row.name))
    .map(({ row, alert }) => ({ itemId: row.id, name: row.name, level: alert.level, title: alert.title, message: alert.message }));
}
