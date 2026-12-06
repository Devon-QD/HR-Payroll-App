import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { AssetScanResultPanel } from "@/src/modules/assets/components/asset-scan-result-panel";
import { findAssetByLookupQuery } from "@/src/modules/assets/data/find-asset-by-lookup";
import { getAssetAssignOptions } from "@/src/modules/assets/data/get-assets";
import {
  getAssetScanCard,
  listOpenVerificationCampaigns,
} from "@/src/modules/assets/data/get-verifications";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { normalizeAssetLookupQuery } from "@/src/modules/assets/lib/asset-lookup";

export const metadata: Metadata = {
  title: "Asset lookup",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  q?: string;
  tag?: string;
  mode?: string;
  campaign?: string;
}>;

function parseMode(value: string | undefined): "lookup" | "assign" | "verify" {
  if (value === "assign" || value === "verify") return value;
  return "lookup";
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
  const interactive = mode !== "lookup" || Boolean(campaignId);
  // Scan actions: assign follows the user's assign grants (each action
  // re-checks the asset); campaigns are organisation-wide verify only.
  const canManage = access.can("assign");
  const canVerify = access.canEverywhere("verify");

  let matchId: string | null = null;
  if (query) {
    const match = await findAssetByLookupQuery(query);
    if (match) {
      matchId = match.id;
      // Plain QR / lookup keeps deep-link to detail; assign/verify stay on scan UX.
      if (!interactive) {
        redirect(`/assets/${match.id}`);
      }
    }
  }

  const [scanCard, openCampaigns, options] = await Promise.all([
    matchId && interactive ? getAssetScanCard(matchId) : Promise.resolve(null),
    canVerify ? listOpenVerificationCampaigns() : Promise.resolve([]),
    canManage && interactive ? getAssetAssignOptions() : Promise.resolve(null),
  ]);

  return (
    <PageShell size="md">
      <PageHeader
        title="Find asset"
        description={
          mode === "verify"
            ? "Scan a tag to record a verification observation (register unchanged until reconcile)."
            : mode === "assign"
              ? "Scan a tag to assign or transfer without leaving this page."
              : "Scan or enter an asset tag or asset number."
        }
      />

      {mode !== "lookup" || campaignId ? (
        <p className="mb-4 text-xs text-muted-foreground">
          Mode: {mode}
          {campaignId ? ` · campaign ${campaignId.slice(0, 8)}…` : ""}
          {" · "}
          <Link href="/assets/by-tag" className="underline">
            clear mode
          </Link>
          {canVerify ? (
            <>
              {" · "}
              <Link href="/assets/verifications" className="underline">
                campaigns
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      <form
        action="/assets/by-tag"
        method="get"
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        {mode !== "lookup" ? (
          <input type="hidden" name="mode" value={mode} />
        ) : null}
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
          canManage={canManage}
          mode={mode}
          campaignId={campaignId}
          openCampaigns={openCampaigns}
          options={options}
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

      {!query ? (
        <div className="mt-6 space-y-2 text-sm text-muted-foreground">
          <p>
            Labels encode an opaque link to this page — no employee or purchase
            details are in the QR code.
          </p>
          {canManage ? (
            <p>
              For floor walks use{" "}
              <Link
                href="/assets/by-tag?mode=verify"
                className="underline"
              >
                verify mode
              </Link>{" "}
              or{" "}
              <Link href="/assets/by-tag?mode=assign" className="underline">
                assign mode
              </Link>
              .
            </p>
          ) : null}
        </div>
      ) : null}
    </PageShell>
  );
}
