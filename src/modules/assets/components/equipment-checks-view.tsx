import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { parseSortOrder, sortRows, type ListUrlState } from "@/src/lib/collection-url";
import { listVerificationCampaigns } from "@/src/modules/assets/data/get-verifications";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";

type Campaign = Awaited<ReturnType<typeof listVerificationCampaigns>>[number];

const SORT_ACCESSORS: Record<string, (row: Campaign) => string | number> = {
  name: (row) => row.name,
  status: (row) => row.status,
  observed: (row) => row.observedCount,
  variance: (row) => row.varianceCount,
};

/** Formal checks of the equipment: what was expected, what was seen, and what differs. */
export async function EquipmentChecksView({ canManage, params }: { canManage: boolean; params: { sort?: string; order?: string } }) {
  const campaigns = await listVerificationCampaigns();

  const sortField =
    params.sort && params.sort in SORT_ACCESSORS ? params.sort : undefined;
  const sortOrder = parseSortOrder(params.order);
  const rows = sortField
    ? sortRows(campaigns, SORT_ACCESSORS[sortField], sortOrder)
    : campaigns;
  const listUrl: ListUrlState = {
    basePath: "/assets/count",
    params: { view: "equipment", sort: sortField, order: sortField ? sortOrder : undefined },
  };

  return (
    <DataTable
      caption="Equipment checks"
      rows={rows}
      getRowId={(campaign) => campaign.id}
      rowHref={(campaign) => `/assets/verifications/${campaign.id}`}
      rowLabel={(campaign) => `Open ${campaign.name}`}
      url={listUrl}
      sort={{ field: sortField, order: sortOrder }}
      empty={
        <EmptyState
          variant="dashed"
          description={`No equipment checks yet.${
            canManage
              ? " Press New check, start it, then scan the tags."
              : ""
          }`}
        />
      }
      columns={[
        {
          id: "name",
          header: "Check",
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
          header: "Seen",
          sortKey: "observed",
          align: "end",
          cellClassName: "tabular-nums",
          cell: (campaign) =>
            `${campaign.observedCount}/${campaign.expectedCount}`,
        },
        {
          id: "variance",
          header: "Differences",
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
  );
}
