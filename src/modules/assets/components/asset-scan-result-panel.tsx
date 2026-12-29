"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { AssetActionButtons } from "@/src/modules/assets/components/asset-actions";
import { RecordObservationForm } from "@/src/modules/assets/components/verification-campaign-forms";
import type { AssetActionsData } from "@/src/modules/assets/data/get-asset-actions";
import type { AssetScanCard } from "@/src/modules/assets/data/get-verifications";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { employeeLabel } from "@/src/modules/assets/lib/employee-label";
import { BoardHolderChip } from "@/src/modules/assets/components/board-holder-chip";

export function AssetScanResultPanel({
  asset,
  actions,
  canVerify,
  campaignId,
  openCampaigns,
  returnTo,
}: {
  asset: AssetScanCard;
  /** Give out, Take back, Move and Repair. */
  actions: AssetActionsData | null;
  /** Recording it in a count. */
  canVerify: boolean;
  campaignId: string | null;
  openCampaigns: Array<{ id: string; name: string }>;
  returnTo: string;
}) {
  const [selectedCampaignId, setSelectedCampaignId] = useState(
    campaignId ?? openCampaigns[0]?.id ?? "",
  );

  const custodian = asset.assignedEmployee
    ? employeeLabel(asset.assignedEmployee)
    : asset.location
      ? `${asset.location.name}${asset.status === "ASSIGNED" ? "" : " (in stock)"}`
      : "Nobody, and no place is recorded";

  return (
    <div className="mt-6 space-y-4 rounded-lg border border-border/70 px-4 py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-lg font-semibold tracking-tight">
            {asset.assetNumber}
            {asset.assetTag ? (
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                tag {asset.assetTag}
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {labelAssetEnum(asset.assetType)} · {labelAssetEnum(asset.status)} ·{" "}
            {labelAssetEnum(asset.condition)}
          </p>
          <p className="mt-1 text-sm">
            {[asset.manufacturer, asset.modelName].filter(Boolean).join(" ") ||
              "—"}
            {asset.serialNumber ? ` · S/N ${asset.serialNumber}` : ""}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            With: {custodian}{" "}
            <BoardHolderChip holder={asset.assignedEmployee} />
          </p>
        </div>
        <Button
          nativeButton={false}
          variant="outline"
          render={<Link href={`/assets/${asset.id}`} />}
        >
          Open record
        </Button>
      </div>

      {actions ? <div className="border-t border-border/60 pt-4"><AssetActionButtons data={actions} returnTo={returnTo} /></div> : null}

      {canVerify ? (
        <div className="space-y-3 rounded-md border border-border/60 p-3">
          <div>
            <label
              htmlFor="scan-campaign"
              className="text-xs text-muted-foreground"
            >
              Open campaign
            </label>
            {openCampaigns.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">
                No open campaigns.{" "}
                <Link href="/assets/verifications/new" className="underline">
                  Create one
                </Link>
                .
              </p>
            ) : (
              <select
                id="scan-campaign"
                className="mt-1 flex h-9 w-full max-w-md rounded-md border border-input bg-transparent px-3 text-sm"
                value={selectedCampaignId}
                onChange={(event) => setSelectedCampaignId(event.target.value)}
              >
                {openCampaigns.map((campaign) => (
                  <option key={campaign.id} value={campaign.id}>
                    {campaign.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          {selectedCampaignId ? (
            <RecordObservationForm
              campaignId={selectedCampaignId}
              assetId={asset.id}
              compact
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
