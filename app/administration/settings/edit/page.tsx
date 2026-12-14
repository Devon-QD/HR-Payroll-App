import type { Metadata } from "next";

import { DomainSettingsForm } from "@/src/modules/admin/components/domain-settings-form";
import { isEditableInAdvanced } from "@/src/modules/admin/lib/setting-owners";
import { getDomainSettings } from "@/src/modules/admin/data/get-domain-settings";

export const metadata: Metadata = {
  title: "Edit Advanced Settings",
};

export const dynamic = "force-dynamic";

export default async function EditDomainSettingsPage() {
  // A setting with its own page is changed there, where it is checked first.
  const settings = (await getDomainSettings()).filter((setting) => isEditableInAdvanced(setting.settingCode));

  return <DomainSettingsForm settings={settings} />;
}
