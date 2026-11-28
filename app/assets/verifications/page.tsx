import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { listVerificationCampaigns } from "@/src/modules/assets/data/get-verifications";
import { requireAssetsViewAccess } from "@/src/modules/assets/data/require-assets-access";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";

export const metadata: Metadata = {
  title: "Asset verification",
};

export const dynamic = "force-dynamic";

export default async function AssetVerificationsPage() {
  const capabilities = await requireAssetsViewAccess();
  const campaigns = await listVerificationCampaigns();
  const canManage = capabilities.can("assets.manage");

  return (
    <PageShell size="lg">
      <PageHeader
        title="Verification campaigns"
        description="Physical cycle counts — observations are stored; register updates require reconcile."
        actions={
          canManage ? (
            <PageActionsEnd>
              <Button
                nativeButton={false}
                render={<Link href="/assets/verifications/new" />}
              >
                New campaign
              </Button>
            </PageActionsEnd>
          ) : null
        }
      />

      {campaigns.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          No verification campaigns yet.
          {canManage ? " Create a draft, start a snapshot, then scan tags." : ""}
        </p>
      ) : (
        <ul className="mt-6 divide-y divide-border/70 border-y border-border/70">
          {campaigns.map((campaign) => (
            <li key={campaign.id}>
              <Link
                href={`/assets/verifications/${campaign.id}`}
                className="flex flex-wrap items-baseline justify-between gap-2 px-1 py-3 hover:bg-muted/40"
              >
                <div>
                  <p className="font-medium">{campaign.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {labelAssetEnum(campaign.status)}
                    {campaign.scopeAssetType
                      ? ` · ${labelAssetEnum(campaign.scopeAssetType)}`
                      : ""}
                    {campaign.scopeCategory
                      ? ` · ${labelAssetEnum(campaign.scopeCategory)}`
                      : ""}
                  </p>
                </div>
                <p className="text-sm text-muted-foreground">
                  {campaign.observedCount}/{campaign.expectedCount} observed
                  {campaign.varianceCount > 0
                    ? ` · ${campaign.varianceCount} variance`
                    : ""}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
