import type { Metadata } from "next";

import { CalmCard } from "@/src/components/record/detail";
import { ConsumablesSetupFrame } from "@/src/modules/consumables/components/consumables-setup-frame";
import { ConsumablesSettingsForm } from "@/src/modules/consumables/components/setup-forms";
import { requireConsumablesManagePage } from "@/src/modules/consumables/data/consumables-access";
import { getConsumablesSettings } from "@/src/modules/consumables/data/consumables-settings";

export const metadata: Metadata = { title: "Consumables alerts and approvals" };
export const dynamic = "force-dynamic";

export default async function ConsumablesAlertsPage() {
  const access = await requireConsumablesManagePage();
  const settings = await getConsumablesSettings(access.organizationId);
  return (
    <ConsumablesSetupFrame access={access} current="alerts" description="Who hears about low stock, which orders need a second person, and when to warn about early swaps and expiry.">
      <CalmCard title="Alerts and approvals">
        <ConsumablesSettingsForm settings={settings} />
      </CalmCard>
    </ConsumablesSetupFrame>
  );
}
