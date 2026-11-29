import Link from "next/link";
import type { Metadata } from "next";
import { Package, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageShell } from "@/src/components/layout/page-shell";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import {
  HubAttentionStrip,
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { AssetRegisterBreakdown } from "@/src/modules/assets/components/asset-register-breakdown";
import { AssetRegisterDirectory } from "@/src/modules/assets/components/asset-register-directory";
import { AssetWorkspaceModeToggle } from "@/src/modules/assets/components/asset-workspace-mode-toggle";
import {
  getAssetAttentionMetrics,
  getAssetRegisterSummary,
} from "@/src/modules/assets/data/get-asset-attention-metrics";
import { getAssetRegister } from "@/src/modules/assets/data/get-assets";
import { requireAssetsViewAccess } from "@/src/modules/assets/data/require-assets-access";
import { buildListFilterUrl } from "@/src/lib/list-filter-url";
import {
  ASSET_STATUSES,
  labelAssetEnum,
  parseAssetCategory,
  parseAssetStatus,
  parseAssetType,
} from "@/src/modules/assets/lib/asset-enums";
import {
  ASSETS_HEADER_ACTIONS_SLOT_CLASS,
  ASSETS_SHELL_SIZE,
} from "@/src/modules/assets/lib/assets-shell";

export const metadata: Metadata = {
  title: "Asset register",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  query?: string;
  status?: string;
  assetType?: string;
  category?: string;
  warranty?: string;
  /** Open loans past AssetAssignment.expectedReturnAt (UTC day). */
  loan?: string;
  page?: string;
}>;

function parseWarrantyFilter(value: string | undefined): {
  warrantyWithinDays: number | null;
  warrantyExpiredOnly: boolean;
} {
  if (value === "expired") {
    return { warrantyWithinDays: null, warrantyExpiredOnly: true };
  }
  if (value === "30" || value === "60" || value === "90") {
    return {
      warrantyWithinDays: Number(value),
      warrantyExpiredOnly: false,
    };
  }
  return { warrantyWithinDays: null, warrantyExpiredOnly: false };
}

function parsePage(value: string | undefined): number {
  const page = Number(value);
  return Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
}

export default async function AssetsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const [capabilities, params, attention, summary] = await Promise.all([
    requireAssetsViewAccess(),
    searchParams,
    getAssetAttentionMetrics(),
    getAssetRegisterSummary(),
  ]);
  const status = parseAssetStatus(params.status);
  const assetType = parseAssetType(params.assetType);
  const category = parseAssetCategory(params.category);
  const warranty = parseWarrantyFilter(params.warranty);
  const overdueLoansOnly = params.loan === "overdue";
  const page = parsePage(params.page);

  const data = await getAssetRegister({
    query: params.query,
    status,
    assetType,
    category,
    warrantyWithinDays: warranty.warrantyWithinDays,
    warrantyExpiredOnly: warranty.warrantyExpiredOnly,
    overdueLoansOnly,
    page,
  });

  const exportQuery = new URLSearchParams();
  if (params.query) exportQuery.set("query", params.query);
  if (params.status) exportQuery.set("status", params.status);
  if (params.assetType) exportQuery.set("assetType", params.assetType);
  if (params.category) exportQuery.set("category", params.category);
  if (params.warranty) exportQuery.set("warranty", params.warranty);
  if (params.loan) exportQuery.set("loan", params.loan);
  const exportHref = `/assets/export${exportQuery.toString() ? `?${exportQuery}` : ""}`;

  const canManage = capabilities.can("assets.manage");
  const overflowItems = [
    ...(canManage
      ? [
          { key: "bulk-receive", label: "Bulk receive", href: "/assets/receive" },
          {
            key: "verifications",
            label: "Verification campaigns",
            href: "/assets/verifications",
          },
        ]
      : []),
    { key: "find-by-tag", label: "Find by tag / QR", href: "/assets/by-tag" },
    { key: "export", label: "Export Excel", href: exportHref },
  ];

  const listFilters = {
    query: params.query,
    status: params.status,
    assetType: params.assetType,
    category: params.category,
    warranty: params.warranty,
    loan: params.loan,
  };

  const attentionChips = (
    [
      attention.warrantyWithin90Count > 0
        ? {
            key: "warranty",
            href: buildListFilterUrl("/assets", {
              ...listFilters,
              warranty: "90",
            }),
            label: "Warranty · 90 days",
            count: attention.warrantyWithin90Count,
            active: params.warranty === "90",
          }
        : null,
      summary.warrantyExpiredCount > 0
        ? {
            key: "warranty-expired",
            href: buildListFilterUrl("/assets", {
              ...listFilters,
              warranty: "expired",
            }),
            label: "Warranty expired",
            count: summary.warrantyExpiredCount,
            active: params.warranty === "expired",
          }
        : null,
      attention.overdueLoanCount > 0
        ? {
            key: "overdue-loans",
            href: buildListFilterUrl("/assets", {
              ...listFilters,
              loan: "overdue",
            }),
            label: "Overdue loans",
            count: attention.overdueLoanCount,
            active: overdueLoansOnly,
          }
        : null,
    ] as const
  ).filter((chip): chip is NonNullable<typeof chip> => chip != null);

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Assets"
        description="Track company hardware and property, who holds it, and warranty dates."
        icon={Package}
        actions={
          <div className={ASSETS_HEADER_ACTIONS_SLOT_CLASS}>
            <PageActionsEnd>
              <AssetWorkspaceModeToggle />
              {canManage ? (
                <Button
                  nativeButton={false}
                  render={<Link href="/assets/new" />}
                >
                  <Plus />
                  New asset
                </Button>
              ) : null}
              <OverflowMenu label="Asset list actions" items={overflowItems} />
            </PageActionsEnd>
          </div>
        }
      />

      {attentionChips.length > 0 ? (
        <HubAttentionStrip className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-medium">Needs attention</span>
          {attentionChips.map((chip) => (
            <Link
              key={chip.key}
              href={chip.href}
              className={
                chip.active
                  ? "rounded-none border border-warning/60 bg-warning/20 px-2 py-0.5 text-xs font-medium tabular-nums"
                  : "rounded-none border border-warning/30 px-2 py-0.5 text-xs tabular-nums hover:bg-warning/15"
              }
            >
              {chip.label}
              <span className="ml-1.5 font-semibold">{chip.count}</span>
            </Link>
          ))}
        </HubAttentionStrip>
      ) : null}

      <HubMetricGrid columns={6}>
        {ASSET_STATUSES.map((value) => (
          <HubMetricTile
            key={value}
            density="compact"
            href={buildListFilterUrl("/assets", {
              ...listFilters,
              status: value,
            })}
            label={labelAssetEnum(value)}
            value={summary.statusCounts[value]}
            active={status === value}
            emphasize={
              (value === "IN_REPAIR" || value === "LOST" || value === "STOLEN") &&
              summary.statusCounts[value] > 0
            }
          />
        ))}
      </HubMetricGrid>

      <AssetRegisterBreakdown summary={summary} filters={listFilters} />

      <AssetRegisterDirectory
        data={data}
        filters={{
          query: params.query,
          status: status ?? undefined,
          assetType: assetType ?? undefined,
          category: category ?? undefined,
          warranty: params.warranty,
          loan: params.loan,
          page: params.page,
        }}
      />
    </PageShell>
  );
}