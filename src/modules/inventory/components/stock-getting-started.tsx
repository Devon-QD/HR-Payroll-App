import Link from "@/src/components/app/link";
import { StarterSetupButton } from "@/src/modules/inventory/components/settings-forms";
import type { InventoryAccess } from "@/src/modules/inventory/data/inventory-access";

/** The three steps before there is any stock to list; gone once there are items. */
export function StockGettingStarted({ access, hasCategories, hasUnits, hasLocations, hasItems }: { access: InventoryAccess; hasCategories: boolean; hasUnits: boolean; hasLocations: boolean; hasItems: boolean }) {
  if (hasItems && hasLocations) return null;
  const canSet = access.can("inventory.items.manage");
  const steps = [
    { done: hasCategories && hasUnits, text: "Categories and units: what you keep and what it is counted in.", href: "/assets/inventory/settings", show: canSet },
    { done: hasLocations, text: "The store rooms, shelves and bins that hold stock.", href: "/assets/inventory/settings/stock-locations", show: access.can("inventory.settings") },
    { done: hasItems, text: "Your items, with the stock already on the shelf.", href: "/assets/inventory/items/new", show: canSet },
  ];
  if (!steps.some((s) => s.show)) return null;
  return (
    <div className="rounded-xl border border-dashed border-border-strong bg-card p-4 text-sm" data-testid="inventory-getting-started">
      <p className="font-medium text-heading">Set up inventory in three steps</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
        {steps.map((s) => (
          <li key={s.href} className={s.done ? "line-through" : undefined}>
            {s.show && !s.done ? (
              <Link href={s.href} className="text-primary hover:underline">
                {s.text}
              </Link>
            ) : (
              s.text
            )}
          </li>
        ))}
      </ol>
      {canSet && !(hasCategories && hasUnits) ? (
        <div className="mt-3">
          <StarterSetupButton />
        </div>
      ) : null}
    </div>
  );
}

