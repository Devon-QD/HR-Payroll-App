import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { PackageOpen } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { inventoryNavAccess, type InventoryAccess } from "@/src/modules/inventory/data/inventory-access";

/** Header and page menu shared by the supplies pages. */
export function InventoryFrame({
  access,
  title = "Inventory",
  description,
  icon = PackageOpen,
  actions,
  subTabs,
  children,
}: {
  access: InventoryAccess;
  title?: string;
  description: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  subTabs?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PhonePageMenu />
      <PageHeader title={title} description={description} icon={icon} actions={actions} />
      {/* One drop-down does this on a phone. */}
      <div className="hidden md:contents">
        <AssetSectionTabs access={inventoryNavAccess(access)} current="register" />
      </div>
      {subTabs}
      <div className="mt-4 space-y-4">{children}</div>
    </PageShell>
  );
}
