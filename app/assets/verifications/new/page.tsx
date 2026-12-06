import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CreateVerificationCampaignForm } from "@/src/modules/assets/components/verification-campaign-forms";
import { getAssetLocations } from "@/src/modules/assets/data/get-assets";
import { requireVerificationAccess } from "@/src/modules/assets/data/require-assets-access";

export const metadata: Metadata = {
  title: "New verification campaign",
};

export const dynamic = "force-dynamic";

export default async function NewVerificationCampaignPage() {
  await requireVerificationAccess("manage");
  const locations = await getAssetLocations();

  return (
    <PageShell size="md">
      <PageHeader
        title="New verification campaign"
        description="Draft a scoped cycle count. Starting creates a snapshot; observations do not overwrite the register."
      />
      <div className="mt-6">
        <CreateVerificationCampaignForm locations={locations} />
      </div>
    </PageShell>
  );
}
