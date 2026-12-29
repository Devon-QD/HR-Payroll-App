import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { DataTable } from "@/src/components/app/collection";
import { CollectionTemplate } from "@/src/components/app/collection/collection-template";
import { EmptyState } from "@/src/components/app/states/states";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import {
  parseSortOrder,
  sortRows,
  type ListUrlState,
} from "@/src/lib/collection-url";
import { listVerificationCampaigns } from "@/src/modules/assets/data/get-verifications";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { requireVerificationAccess } from "@/src/modules/assets/data/require-assets-access";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";

export const metadata: Metadata = {
  title: "Asset verification",
};

export const dynamic = "force-dynamic";

type Campaign = Awaited<ReturnType<typeof listVerificationCampaigns>>[number];

const SORT_ACCESSORS: Record<string, (row: Campaign) => string | number> = {
  name: (row) => row.name,
  status: (row) => row.status,
  observed: (row) => row.observedCount,
  variance: (row) => row.varianceCount,
};

export default async function AssetVerificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; order?: string }>;
}) {
  const [{ access, canManage }, params] = await Promise.all([
    requireVerificationAccess(),
    searchParams,
  ]);
  const campaigns = await listVerificationCampaigns();

  const sortField =
    params.sort && params.sort in SORT_ACCESSORS ? params.sort : undefined;
  const sortOrder = parseSortOrder(params.order);
  const rows = sortField
    ? sortRows(campaigns, SORT_ACCESSORS[sortField], sortOrder)
    : campaigns;
  const listUrl: ListUrlState = {
    basePath: "/assets/verifications",
    params: { sort: sortField, order: sortField ? sortOrder : undefined },
  };

  return (
    <CollectionTemplate
      header={
        <>
        <PageHeader
          title="Verification campaigns"
          description="Physical cycle counts — observations are stored; register updates require reconcile."
          actions={
            canManage ? (
              <PageActionsEnd>
                <Button variant="outline" nativeButton={false} render={<Link href="/assets/count" />}>
                  What is due
                </Button>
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
        <AssetSectionTabs access={access} current="verification" />
        </>
      }
    >
      <DataTable
        caption="Verification campaigns"
        rows={rows}
        getRowId={(campaign) => campaign.id}
        rowHref={(campaign) => `/assets/verifications/${campaign.id}`}
        rowLabel={(campaign) => `Open ${campaign.name}`}
        url={listUrl}
        sort={{ field: sortField, order: sortOrder }}
        empty={
          <EmptyState
            variant="dashed"
            description={`No verification campaigns yet.${
              canManage
                ? " Create a draft, start a snapshot, then scan tags."
                : ""
            }`}
          />
        }
        columns={[
          {
            id: "name",
            header: "Campaign",
            sortKey: "name",
            cell: (campaign) => <span className="font-medium">{campaign.name}</span>,
          },
          {
            id: "status",
            header: "Status",
            sortKey: "status",
            card: "subtitle",
            cell: (campaign) => labelAssetEnum(campaign.status),
          },
          {
            id: "scope",
            header: "Scope",
            hideBelow: "lg",
            cell: (campaign) =>
              [campaign.scopeAssetType, campaign.scopeCategory]
                .flatMap((value) => (value ? [labelAssetEnum(value)] : []))
                .join(" · ") || (
                <span className="text-muted-foreground">All assets</span>
              ),
          },
          {
            id: "observed",
            header: "Observed",
            sortKey: "observed",
            align: "end",
            cellClassName: "tabular-nums",
            cell: (campaign) =>
              `${campaign.observedCount}/${campaign.expectedCount}`,
          },
          {
            id: "variance",
            header: "Variance",
            sortKey: "variance",
            defaultOrder: "desc",
            align: "end",
            cellClassName: "tabular-nums",
            cell: (campaign) =>
              campaign.varianceCount > 0 ? (
                campaign.varianceCount
              ) : (
                <span className="text-muted-foreground">—</span>
              ),
          },
        ]}
      />
    </CollectionTemplate>
  );
}
