import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";

export type ConsumablesSetupKey = "categories" | "suppliers" | "stores" | "levels" | "kits" | "budgets" | "alerts";

export const CONSUMABLES_SETUP_LINKS: { key: ConsumablesSetupKey; label: string; href: string }[] = [
  { key: "categories", label: "Categories", href: "/assets/consumables/setup" },
  { key: "suppliers", label: "Suppliers", href: "/assets/consumables/setup/suppliers" },
  { key: "stores", label: "Stores", href: "/assets/consumables/setup/stores" },
  { key: "levels", label: "Stock levels", href: "/assets/consumables/setup/levels" },
  { key: "kits", label: "Kits", href: "/assets/consumables/setup/kits" },
  { key: "budgets", label: "Budgets", href: "/assets/consumables/setup/budgets" },
  { key: "alerts", label: "Alerts and approvals", href: "/assets/consumables/setup/alerts" },
];

/** The pages inside Consumables setup, under the Assets tabs. */
export function ConsumablesSetupTabs({ current }: { current: ConsumablesSetupKey }) {
  return (
    <WorkspaceEntityTabs
      ariaLabel="Consumables setup pages"
      className="-mt-3 border-b-0 pb-0 sm:-mt-5"
      tabs={CONSUMABLES_SETUP_LINKS.map((l) => ({ id: l.key, href: l.href, label: l.label, current: l.key === current }))}
    />
  );
}
