import { assetSetupLinks, type AssetNavAccess } from "@/src/modules/assets/lib/asset-sections";
import type { InventoryPermission } from "@/src/modules/inventory/lib/permissions";

export type SetupLink = { id: string; title: string; detail: string; href: string };
export type SetupGroup = { title: string; links: SetupLink[] };

const ASSET: Record<string, { group: string; title: string; detail: string }> = {
  access: { group: "Registers", title: "Registers and who manages them", detail: "What each register holds, who may see, repair or manage it, and how often it is counted" },
  groups: { group: "Equipment", title: "Categories and details", detail: "The kinds of equipment, and what is asked for each" },
  lists: { group: "Equipment", title: "How equipment is used and owned", detail: "The choices offered on an equipment record" },
  missing: { group: "Records to complete", title: "Missing details", detail: "Records without a supplier, cost, serial number or other detail" },
  names: { group: "Records to complete", title: "Model names", detail: "Join different spellings of the same model" },
  classify: { group: "Records to complete", title: "Records without a category or place", detail: "Put them where they belong, many at a time" },
};
const STOCK: { id: string; title: string; detail: string; href: string; permission: InventoryPermission }[] = [
  { id: "stock-categories", title: "Kinds of supplies", detail: "How supplies are grouped, which register looks after them, and what staff may just take", href: "/assets/inventory/settings", permission: "inventory.items.manage" },
  { id: "stock-levels", title: "When to reorder", detail: "The level that puts an item on Needs attention", href: "/assets/inventory/settings/levels", permission: "inventory.thresholds.manage" },
  { id: "stock-places", title: "Store rooms", detail: "The places that hold supplies", href: "/assets/inventory/settings/stock-locations", permission: "inventory.settings" },
  { id: "stock-suppliers", title: "Suppliers", detail: "Who supplies are bought from", href: "/assets/inventory/settings/suppliers", permission: "inventory.items.manage" },
  { id: "stock-units", title: "Units and packs", detail: "What supplies are counted in", href: "/assets/inventory/settings/units", permission: "inventory.items.manage" },
  { id: "stock-kits", title: "Starter kits", detail: "What a new person is given together", href: "/assets/inventory/settings/kits", permission: "inventory.items.manage" },
  { id: "stock-fields", title: "Extra details for supplies", detail: "Your own fields, such as colour", href: "/assets/inventory/settings/fields", permission: "inventory.settings" },
];
const ORDER = ["Registers", "Equipment", "Supplies", "Records to complete"];

/** Everything this person may set up in Resources, on one page. Empty when there is nothing. */
export function resourceSetup(access: AssetNavAccess | null, mayStock: (permission: InventoryPermission) => boolean): SetupGroup[] {
  const links = [
    ...(access ? assetSetupLinks(access).map((link) => ({ ...ASSET[link.key]!, id: link.key as string, href: link.href })) : []),
    ...STOCK.filter((link) => mayStock(link.permission)).map(({ permission: _, ...link }) => ({ ...link, group: "Supplies" })),
  ];
  return ORDER.map((title) => ({ title, links: links.filter((link) => link.group === title).map(({ group: _, ...link }) => link) })).filter((group) => group.links.length > 0);
}
