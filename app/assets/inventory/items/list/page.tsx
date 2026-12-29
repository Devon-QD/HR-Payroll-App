import type { Metadata } from "next";
import { ListPlus } from "lucide-react";

import { ListGridForm } from "@/src/components/list-grid/list-grid-form";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { checkItems, saveItems } from "@/src/modules/inventory/actions/item-list";
import { requireInventoryPage } from "@/src/modules/inventory/data/inventory-access";
import { getItemFormOptions } from "@/src/modules/inventory/data/get-inventory";
import { ITEM_LIST_COLUMNS } from "@/src/modules/inventory/lib/item-list";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";

export const metadata: Metadata = { title: "Add a list of items" };
export const dynamic = "force-dynamic";

/** Many stock items in one go, typed or pasted, with what is on the shelf now. */
export default async function ItemListPage() {
  const access = await requireInventoryPage("inventory.items.manage");
  const options = await getItemFormOptions(access.organizationId);
  const suggestions: Record<string, readonly string[]> = {
    category: options.categories.map((c) => c.label),
    unit: options.units.map((u) => u.name),
    location: options.locations.map((l) => l.label),
    supplier: options.suppliers.map((s) => s.name),
  };
  const hidden = [access.can("inventory.receive") ? null : "openingQuantity", access.can("inventory.receive") ? null : "openingUnitCost", access.can("inventory.receive") ? null : "location", access.can("inventory.thresholds.manage") ? null : "reorderAt"];
  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader title="Add a list of items" icon={ListPlus} description="Many stock items in one go. Check the list, fix what it points out, then add them." />
      <div className="mt-4">
        <ListGridForm
          columns={ITEM_LIST_COLUMNS.filter((c) => !hidden.includes(c.key)).map((column) => (suggestions[column.key] ? { ...column, options: suggestions[column.key] } : column))}
          noun={{ one: "item", many: "items" }}
          saveLabel="Add {n}"
          check={checkItems}
          save={saveItems}
          doneHref="/assets?part=supplies"
          testId="item-list"
        />
      </div>
    </PageShell>
  );
}
