import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PageShell } from "@/src/components/layout/page-shell";
import { DraftPrefill } from "@/src/modules/admin/components/draft-prefill";
import { getReturnedDraftForEdit } from "@/src/modules/admin/data/get-record-drafts";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { DRAFT_PERMISSIONS } from "@/src/modules/admin/lib/record-drafts";
import { AssetBulkReceiveForm } from "@/src/modules/assets/components/asset-bulk-receive-form";
import { getAssetLocations } from "@/src/modules/assets/data/get-assets";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "Bulk receive assets",
};

export const dynamic = "force-dynamic";

/** A batch is entered for review; a second person on the assets team approves it. */
export default async function AssetBulkReceivePage({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const [enabled, capabilities, organizationId, params] = await Promise.all([
    isFeatureEnabled("assets"),
    getUserCapabilities(),
    getSessionOrganizationId(),
    searchParams,
  ]);
  if (!enabled) notFound();
  if (!capabilities) redirect("/login");
  if (!capabilities.canAny(...DRAFT_PERMISSIONS.ASSET.submit)) notFound();

  const [locations, draft] = await Promise.all([
    getAssetLocations(),
    params.draft && organizationId
      ? getReturnedDraftForEdit(organizationId, "ASSET", params.draft, capabilities.userId)
      : Promise.resolve(null),
  ]);

  return (
    <PageShell>
      <AssetBulkReceiveForm
        locations={locations}
        draftId={draft?.id}
        initialPairAccessories={draft?.payload.pairAccessories === "1"}
      />
      {draft ? <DraftPrefill formTestId="bulk-receive-form" payload={draft.payload} /> : null}
    </PageShell>
  );
}
