import type { Metadata } from "next";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { DeskSettingsForm } from "@/src/modules/communication/helpdesk/components/desk-settings-form";
import { getDeskViewer } from "@/src/modules/communication/helpdesk/data/get-help-desk";
import { CONFIDENTIAL_PERMISSION } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";
import {
  loadHelpDeskSettings,
  usersHolding,
} from "@/src/modules/communication/helpdesk/services/help-desk-directory";

export const metadata: Metadata = {
  title: "Help desk settings",
};

export const dynamic = "force-dynamic";

export default async function DeskSettingsPage() {
  const viewer = await getDeskViewer();
  if (!viewer.canConfigure) {
    return <NotFoundState description="Help desk settings need the desk settings permission." />;
  }
  const [settings, holders] = await Promise.all([
    loadHelpDeskSettings(viewer.organizationId),
    usersHolding(viewer.organizationId, [CONFIDENTIAL_PERMISSION]),
  ]);
  const holderIds = new Set(holders.map((h) => h.id));
  const named = settings.confidentialHandlerUserIds.filter((id) => holderIds.has(id));
  return (
    <PageShell size="lg">
      <PageHeader
        title="Help desk settings"
        description="Response-time targets per category, when resolved requests close, and who handles confidential requests."
      />
      <DeskSettingsForm
        targets={settings.targets}
        autoCloseDays={settings.autoCloseDays}
        holders={holders.map((h) => ({ id: h.id, name: h.name }))}
        lead={named[0] ?? null}
        backup={named[1] ?? null}
      />
    </PageShell>
  );
}
