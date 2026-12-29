import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { AssetScanResultPanel } from "@/src/modules/assets/components/asset-scan-result-panel";
import { findAssetByLookupQuery } from "@/src/modules/assets/data/find-asset-by-lookup";
import {
  getAssetScanCard,
  listOpenVerificationCampaigns,
} from "@/src/modules/assets/data/get-verifications";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { normalizeAssetLookupQuery } from "@/src/modules/assets/lib/asset-lookup";

export const metadata: Metadata = {
  title: "Scan for a verification",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  q?: string;
  tag?: string;
  mode?: string;
  campaign?: string;
}>;

/** Older links also say mode=assign; every scan offers the actions now. */
function parseMode(value: string | undefined): "lookup" | "verify" {
  return value === "verify" ? "verify" : "lookup";
}

export default async function AssetByTagLookupPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const access = await requireAssetAccess("view");
  const params = await searchParams;
  const query = normalizeAssetLookupQuery(params.q ?? params.tag);
  const mode = parseMode(params.mode);
  const campaignId = params.campaign?.trim() || null;
  const verifying = mode === "verify" || Boolean(campaignId);
  // Campaigns are organisation-wide verify only; each action re-checks the asset.
  const canVerify = access.canEverywhere("verify");

  // Everyday scans, and the labels already printed, open the item in All items with what can be done to it.
  if (!verifying) redirect(query ? `/assets?query=${encodeURIComponent(query)}` : "/assets");

  const matchId = query ? ((await findAssetByLookupQuery(query))?.id ?? null) : null;

  const [scanCard, openCampaigns] = await Promise.all([
    matchId ? getAssetScanCard(matchId) : Promise.resolve(null),
    canVerify ? listOpenVerificationCampaigns() : Promise.resolve([]),
  ]);

  return (
    <PageShell size="md">
      <PageHeader
        title="Scan for a verification"
        description="Scan a tag to record what you saw. The register does not change until the verification is reconciled."
      />

      <p className="mb-4 text-xs text-muted-foreground">
        <Link href={campaignId ? `/assets/verifications/${campaignId}` : "/assets/count?view=equipment"} className="underline">
          {campaignId ? "Back to the verification" : "All verifications"}
        </Link>
      </p>

      <form
        action="/assets/by-tag"
        method="get"
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        <input type="hidden" name="mode" value="verify" />
        {campaignId ? (
          <input type="hidden" name="campaign" value={campaignId} />
        ) : null}
        <div className="min-w-0 flex-1">
          <label htmlFor="asset-lookup-q" className="text-xs text-muted-foreground">
            Tag or asset number
          </label>
          <Input
            id="asset-lookup-q"
            name="q"
            defaultValue={query}
            autoFocus
            autoComplete="off"
            placeholder="e.g. AST-0001 or physical tag"
            className="mt-1"
          />
        </div>
        <Button type="submit">Look up</Button>
      </form>

      {scanCard ? (
        <AssetScanResultPanel
          asset={scanCard}
          canVerify={canVerify}
          campaignId={campaignId}
          openCampaigns={openCampaigns}
        />
      ) : null}

      {query && !matchId ? (
        <div className="mt-6 space-y-3 rounded-lg border border-border/70 px-4 py-5">
          <p className="text-sm font-medium">No asset matched “{query}”.</p>
          <p className="text-sm text-muted-foreground">
            Check the tag spelling, or open the register to search.
          </p>
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href="/assets" />}
          >
            Open register
          </Button>
        </div>
      ) : null}
    </PageShell>
  );
}
