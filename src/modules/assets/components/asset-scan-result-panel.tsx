"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { AssetAssignForm } from "@/src/modules/assets/components/asset-assign-return-forms";
import { RecordObservationForm } from "@/src/modules/assets/components/verification-campaign-forms";
import type { AssetFormOptions } from "@/src/modules/assets/data/get-assets";
import type { AssetScanCard } from "@/src/modules/assets/data/get-verifications";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { employeeLabel } from "@/src/modules/assets/lib/employee-label";
import { BoardHolderChip } from "@/src/modules/assets/components/board-holder-chip";

export function AssetScanResultPanel({
  asset,
  canManage,
  mode,
  campaignId,
  openCampaigns,
  options,
}: {
  asset: AssetScanCard;
  canManage: boolean;
  mode: "lookup" | "assign" | "verify";
  campaignId: string | null;
  openCampaigns: Array<{ id: string; name: string }>;
  options: AssetFormOptions | null;
}) {
  const [showAssign, setShowAssign] = useState(mode === "assign");
  const [selectedCampaignId, setSelectedCampaignId] = useState(
    campaignId ?? openCampaigns[0]?.id ?? "",
  );
  const showVerify = mode === "verify" || Boolean(campaignId);

  const custodian = asset.assignedEmployee
    ? employeeLabel(asset.assignedEmployee)
    : asset.location
      ? `${asset.location.code} — ${asset.location.name}`
      : "Unassigned";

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
            Custodian: {custodian}{" "}
            <BoardHolderChip holder={asset.assignedEmployee} />
          </p>
        </div>
        <Button
          nativeButton={false}
          variant="outline"
          render={<Link href={`/assets/${asset.id}`} />}
        >
          Open detail
        </Button>
      </div>

      {canManage ? (
        <div className="flex flex-wrap gap-2 border-t border-border/60 pt-4">
          <Button
            type="button"
            variant={showAssign ? "default" : "outline"}
            size="sm"
            onClick={() => setShowAssign((value) => !value)}
          >
            {asset.assignedEmployeeId || asset.locationId
              ? "Transfer / assign"
              : "Assign"}
          </Button>
          {openCampaigns.length > 0 ? (
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              render={
                <Link
                  href={`/assets/by-tag?q=${encodeURIComponent(asset.assetTag || asset.assetNumber)}&mode=verify&campaign=${selectedCampaignId || openCampaigns[0].id}`}
                />
              }
            >
              Verify in campaign
            </Button>
          ) : null}
        </div>
      ) : null}

      {canManage && showAssign && options ? (
        <div className="rounded-md border border-border/60 p-3">
          <AssetAssignForm
            assetId={asset.id}
            options={options}
            currentEmployeeId={asset.assignedEmployeeId}
            isAssigned={Boolean(asset.assignedEmployeeId || asset.locationId)}
            alwaysOpen
            hideChrome
            redirectTo={`/assets/by-tag?q=${encodeURIComponent(asset.assetTag || asset.assetNumber)}&mode=assign`}
            onCancel={() => setShowAssign(false)}
          />
        </div>
      ) : null}

      {canManage && showVerify ? (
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
