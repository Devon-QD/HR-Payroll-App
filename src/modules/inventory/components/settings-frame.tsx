import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { Settings2 } from "lucide-react";

import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { InventoryFrame } from "@/src/modules/inventory/components/inventory-frame";
import { requireInventoryPage, type InventoryAccess, type InventoryPermission } from "@/src/modules/inventory/data/inventory-access";

export type SettingsKey = "categories" | "units" | "suppliers" | "locations" | "levels" | "kits" | "fields";

const LINKS: { key: SettingsKey; label: string; href: string; permission: InventoryPermission }[] = [
  { key: "categories", label: "Categories", href: "/assets/inventory/settings", permission: "inventory.items.manage" },
  { key: "units", label: "Units", href: "/assets/inventory/settings/units", permission: "inventory.items.manage" },
  { key: "suppliers", label: "Suppliers", href: "/assets/inventory/settings/suppliers", permission: "inventory.items.manage" },
  { key: "locations", label: "Stock locations", href: "/assets/inventory/settings/stock-locations", permission: "inventory.settings" },
  { key: "levels", label: "Stock levels", href: "/assets/inventory/settings/levels", permission: "inventory.thresholds.manage" },
  { key: "kits", label: "Starter kits", href: "/assets/inventory/settings/kits", permission: "inventory.items.manage" },
  { key: "fields", label: "Custom fields", href: "/assets/inventory/settings/fields", permission: "inventory.settings" },
];

/** The page's gate: its own permission, or on to the first settings page the viewer may use. */
export async function requireSettingsPage(key: SettingsKey): Promise<InventoryAccess> {
  const access = await requireInventoryPage();
  const link = LINKS.find((l) => l.key === key)!;
  if (!access.can(link.permission)) {
    const first = LINKS.find((l) => access.can(l.permission));
    if (first && first.key !== key) redirect(first.href);
    return requireInventoryPage(link.permission);
  }
  return access;
}

export function SettingsFrame({ access, current, description, children }: { access: InventoryAccess; current: SettingsKey; description: string; children: ReactNode }) {
  const links = LINKS.filter((l) => access.can(l.permission));
  return (
    <InventoryFrame
      access={access}
      current="settings"
      title="Inventory settings"
      icon={Settings2}
      description={description}
      subTabs={
        links.length > 1 ? (
          <WorkspaceEntityTabs
            ariaLabel="Inventory settings pages"
            className="border-b-0 pb-0"
            tabs={links.map((l) => ({ id: l.key, href: l.href, label: l.label, current: l.key === current }))}
          />
        ) : null
      }
    >
      {children}
    </InventoryFrame>
  );
}
