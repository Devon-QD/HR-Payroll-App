import { reconcileBalances } from "@/src/modules/inventory/services/stock-engine";
import { isoDateInTimeZone } from "@/src/lib/today";

let lastRunDay: string | null = null;

/**
 * Once a day: compare every inventory balance with the sum of its ledger.
 * They always agree unless something wrote around the stock engine. A
 * difference is logged for the system health check; stock is never changed
 * here, so a person decides any correction (an adjustment, with a reason).
 */
export async function checkInventoryLedger(now = new Date()): Promise<{ checked: boolean; mismatches: number }> {
  const today = isoDateInTimeZone(now);
  if (lastRunDay === today) return { checked: false, mismatches: 0 };
  lastRunDay = today;
  const mismatches = await reconcileBalances();
  if (mismatches.length > 0) {
    console.error(`[inventory] ${mismatches.length} balance(s) differ from the stock ledger`, mismatches.slice(0, 20));
  }
  return { checked: true, mismatches: mismatches.length };
}
