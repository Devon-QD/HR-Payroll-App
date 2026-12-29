import "server-only";

import { todayIsoDate } from "@/src/lib/today";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { NO_ASSET_WHERE } from "@/src/modules/assets/authz/asset-scope";
import { getResourceHistory } from "@/src/modules/assets/data/get-resource-history";
import { activityRange, findEvents } from "@/src/modules/assets/lib/activity-range";
import type { HistoryEvent } from "@/src/modules/assets/lib/resource-history";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";

export type ActivityQuery = { q?: string; from?: string; to?: string };
/** Newest of each kind read, so a long period cannot slow the server. */
const MOST = 2_000;

/** Everything that happened to equipment and supplies in the period, for the page and its Excel. */
export async function getActivity(organizationId: string, access: AssetAccess | null, stock: InventoryAccess | null, query: ActivityQuery): Promise<{ events: HistoryEvent[]; more: boolean; from: string; to: string }> {
  const range = activityRange(query, todayIsoDate());
  const { events, more } = await getResourceHistory(organizationId, range, { assets: access?.where("view") ?? NO_ASSET_WHERE, stock: stock?.within("inventory.view"), take: MOST });
  return { events: findEvents(events, query.q ?? ""), more, ...range };
}
