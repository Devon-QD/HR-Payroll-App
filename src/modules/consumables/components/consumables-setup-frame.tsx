import type { ReactNode } from "react";
import { Settings2 } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { ConsumablesSetupTabs, type ConsumablesSetupKey } from "@/src/modules/consumables/components/consumables-setup-tabs";
import { consumablesNavAccess, type ConsumablesAccess } from "@/src/modules/consumables/data/consumables-access";

/** Header and tabs shared by every Consumables setup page. */
export function ConsumablesSetupFrame({
  access,
  current,
  description,
  children,
}: {
  access: ConsumablesAccess;
  current: ConsumablesSetupKey;
  description: string;
  children: ReactNode;
}) {
  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader title="Consumables setup" description={description} icon={Settings2} />
      <AssetSectionTabs access={consumablesNavAccess(access)} current="consumables" />
      <ConsumablesSetupTabs current={current} />
      <div className="mt-5 space-y-4">{children}</div>
    </PageShell>
  );
}
