import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { PackageOpen } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { inventoryNavAccess, type InventoryAccess } from "@/src/modules/inventory/data/inventory-access";

export type InventoryTabKey = "stock" | "movements" | "requests" | "stocktakes" | "settings";

/** Inventory's own tabs. More arrive with later phases (Overview, Requests, Stocktakes, Replenish). */
export function inventoryTabs(access: InventoryAccess): { key: InventoryTabKey; label: string; href: string }[] {
  return [
    { key: "stock" as const, label: "Stock", href: "/assets/inventory" },
    { key: "movements" as const, label: "Movements", href: "/assets/inventory/movements" },
    // Requests are decided by people who issue all stock.
    access.within("inventory.view") === null ? { key: "requests" as const, label: "Requests", href: "/assets/inventory/requests" } : null,
    access.can("inventory.stocktake") || access.can("inventory.stocktake.approve")
      ? { key: "stocktakes" as const, label: "Stocktakes", href: "/assets/inventory/stocktakes" }
      : null,
    // Settings are for all stock; a register's own levels are set on each item.
    access.can("inventory.settings") || access.can("inventory.items.manage") || access.capabilities.can("inventory.thresholds.manage")
      ? { key: "settings" as const, label: "Settings", href: "/assets/inventory/settings" }
      : null,
  ].filter((t): t is { key: InventoryTabKey; label: string; href: string } => t !== null);
}

/** Header, Assets tabs and Inventory tabs shared by Inventory's hub pages. */
export function InventoryFrame({
  access,
  current,
  title = "Inventory",
  description,
  icon = PackageOpen,
  actions,
  subTabs,
  children,
}: {
  access: InventoryAccess;
  current: InventoryTabKey;
  title?: string;
  description: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  subTabs?: ReactNode;
  children: ReactNode;
}) {
  const tabs = inventoryTabs(access);
  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PhonePageMenu />
      <PageHeader title={title} description={description} icon={icon} actions={actions} />
      {/* One drop-down does this on a phone. */}
      <div className="hidden md:contents">
        <AssetSectionTabs access={inventoryNavAccess(access)} current="inventory" />
        {tabs.length > 1 ? (
          <WorkspaceEntityTabs
            ariaLabel="Inventory pages"
            className="-mt-3 border-b-0 pb-0 sm:-mt-5"
            tabs={tabs.map((t) => ({ id: t.key, href: t.href, label: t.label, current: t.key === current }))}
          />
        ) : null}
      </div>
      {subTabs}
      <div className="mt-4 space-y-4">{children}</div>
    </PageShell>
  );
}
