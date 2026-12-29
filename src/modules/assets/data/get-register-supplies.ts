import "server-only";

import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { getRegister, type CategoryRow, type RegisterRow } from "@/src/modules/inventory/data/get-inventory";
import type { IssueStyle } from "@/src/modules/inventory/lib/issue-style";

export type RegisterSupply = RegisterRow & { registerId: string | null; style: IssueStyle };

/** The stock this person may see, each with the register that looks after it. Same rows as the stock register. */
export async function getRegisterSupplies(stock: InventoryAccess | null): Promise<RegisterSupply[]> {
  if (!stock?.can("inventory.view")) return [];
  const { rows, categories } = await getRegister(stock.organizationId, {}, stock.within("inventory.view"));
  const byId = new Map<string, CategoryRow>(categories.map((category) => [category.id, category]));
  return rows.map((row) => ({ ...row, registerId: byId.get(row.categoryId)?.lookedAfterBy?.id ?? null, style: byId.get(row.categoryId)?.givenOut ?? "RECORDED" }));
}
