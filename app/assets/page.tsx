import Link from "next/link";
import type { Metadata } from "next";
import { AlarmClock, Boxes, Package, Plus, UserRound, Wrench } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageShell } from "@/src/components/layout/page-shell";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { HubMetricGrid, HubMetricTile } from "@/src/components/layout/hub-ui";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { AssetPreviewPanel } from "@/src/modules/assets/components/asset-preview-panel";
import { AssetRegisterAside } from "@/src/modules/assets/components/asset-register-aside";
import { getAssetPreview } from "@/src/modules/assets/data/get-asset-preview";
import { sinceLabel, trendHint } from "@/src/modules/assets/lib/asset-trend";
import { getAssetMonthBaseline } from "@/src/modules/assets/services/asset-count-snapshot";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { AssetRegisterDirectory } from "@/src/modules/assets/components/asset-register-directory";
import { AssetRegisterWorkspace } from "@/src/modules/assets/components/asset-register-workspace";
import { AssetWorkspaceModeToggle } from "@/src/modules/assets/components/asset-workspace-mode-toggle";
import {
  getAssetAttentionMetrics,
  getAssetRegisterSummary,
} from "@/src/modules/assets/data/get-asset-attention-metrics";
import { getAssetRegister } from "@/src/modules/assets/data/get-assets";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { buildListFilterUrl } from "@/src/lib/list-filter-url";
import {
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
  /** Distinct attention set: expired warranty, 90-day warranty, or overdue loan. */
  attention?: string;
  page?: string;
  /** Asset open in the side panel. */
  asset?: string;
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
  const [access, params, attention, summary] = await Promise.all([
    requireAssetAccess("view"),
    searchParams,
    getAssetAttentionMetrics(),
    getAssetRegisterSummary(),
  ]);
  const status = parseAssetStatus(params.status);
  const assetType = parseAssetType(params.assetType);
  const category = parseAssetCategory(params.category);
  const warranty = parseWarrantyFilter(params.warranty);
  const overdueLoansOnly = params.loan === "overdue";
  const attentionRequiredOnly = params.attention === "required";
  const page = parsePage(params.page);

  const data = await getAssetRegister({
    query: params.query,
    status,
    assetType,
    category,
    warrantyWithinDays: warranty.warrantyWithinDays,
    warrantyExpiredOnly: warranty.warrantyExpiredOnly,
    overdueLoansOnly,
    attentionRequiredOnly,
    page,
  });
  const preview = params.asset ? await getAssetPreview(params.asset) : null;
  // Change since this month's snapshot (taken by the monthly job).
  const organizationId = await getSessionOrganizationId();
  // The snapshot is organisation-wide, so a trend against it would reveal
  // totals outside a scoped viewer's access: only whole-register viewers get it.
  const baseline =
    organizationId && access.canEverywhere("view")
      ? await getAssetMonthBaseline(organizationId)
      : null;
  const since = baseline ? sinceLabel(baseline.takenAt) : null;
  const trend = (current: number, key: "total" | "assigned" | "available" | "inRepair" | "overdueLoans") =>
    trendHint(current, baseline?.[key], since) ?? undefined;

  const exportQuery = new URLSearchParams();
  if (params.query) exportQuery.set("query", params.query);
  if (params.status) exportQuery.set("status", params.status);
  if (params.assetType) exportQuery.set("assetType", params.assetType);
  if (params.category) exportQuery.set("category", params.category);
  if (params.warranty) exportQuery.set("warranty", params.warranty);
  if (params.loan) exportQuery.set("loan", params.loan);
  if (params.attention) exportQuery.set("attention", params.attention);
  const exportHref = `/assets/export${exportQuery.toString() ? `?${exportQuery}` : ""}`;

  // New / bulk receive still go through the intake-draft path (assets.manage).
  const canManage = access.capabilities.can("assets.manage");
  const overflowItems = [
    ...(canManage
      ? [{ key: "bulk-receive", label: "Bulk receive", href: "/assets/receive" }]
      : []),
    ...(access.canEverywhere("manage_permissions")
      ? [{ key: "access", label: "Asset access", href: "/assets/access" }]
      : []),
    ...(access.canEverywhere("configure_categories")
      ? [{ key: "setup", label: "Groups and categories", href: "/assets/setup" }]
      : []),
    ...(access.can("edit")
      ? [{ key: "classify", label: "Classify records", href: "/assets/setup/classify" }]
      : []),
    ...(access.canEverywhere("verify")
      ? [
          {
            key: "verifications",
            label: "Verification campaigns",
            href: "/assets/verifications",
          },
        ]
      : []),
    { key: "locations", label: "Locations", href: "/assets/locations" },
    { key: "departments", label: "Departments", href: "/assets/departments" },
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
    attention: params.attention,
  };

  const tileQuery = { query: params.query };
  // The list's own query string, so opening / closing the panel keeps filters and page.
  const keep = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...listFilters, page: params.page })) {
    if (value) keep.set(key, value);
  }
  const closeHref = `/assets${keep.toString() ? `?${keep.toString()}` : ""}`;
  const totalActive =
    !params.status &&
    !params.assetType &&
    !params.category &&
    !params.warranty &&
    !params.loan &&
    !attentionRequiredOnly;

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

      <HubMetricGrid columns={5}>
        <HubMetricTile
          density="compact"
          icon={Package}
          href={buildListFilterUrl("/assets", tileQuery)}
          label="Total assets"
          value={summary.totalCount}
          active={totalActive}
          hint={trend(summary.totalCount, "total")}
        />
        <HubMetricTile
          density="compact"
          icon={UserRound}
          href={buildListFilterUrl("/assets", {
            ...tileQuery,
            status: "ASSIGNED",
          })}
          label="Assigned"
          value={summary.statusCounts.ASSIGNED}
          active={status === "ASSIGNED" && !attentionRequiredOnly}
          tone="info"
          hint={trend(summary.statusCounts.ASSIGNED, "assigned")}
        />
        <HubMetricTile
          density="compact"
          icon={Boxes}
          href={buildListFilterUrl("/assets", {
            ...tileQuery,
            status: "AVAILABLE",
          })}
          label="Available"
          value={summary.statusCounts.AVAILABLE}
          active={status === "AVAILABLE" && !attentionRequiredOnly}
          tone="success"
          hint={trend(summary.statusCounts.AVAILABLE, "available")}
        />
        <HubMetricTile
          density="compact"
          icon={Wrench}
          href={buildListFilterUrl("/assets", {
            ...tileQuery,
            status: "IN_REPAIR",
          })}
          label="In repair"
          value={summary.statusCounts.IN_REPAIR}
          active={status === "IN_REPAIR" && !attentionRequiredOnly}
          tone={summary.statusCounts.IN_REPAIR > 0 ? "warning" : "default"}
          hint={trend(summary.statusCounts.IN_REPAIR, "inRepair")}
        />
        <HubMetricTile
          density="compact"
          icon={AlarmClock}
          href={buildListFilterUrl("/assets", {
            ...tileQuery,
            loan: "overdue",
          })}
          label="Overdue loans"
          value={attention.overdueLoanCount}
          active={overdueLoansOnly}
          tone={attention.overdueLoanCount > 0 ? "danger" : "default"}
          hint={
            [
              trend(attention.overdueLoanCount, "overdueLoans"),
              summary.attentionRequiredCount > 0 ? `${summary.attentionRequiredCount} need attention in all` : null,
            ]
              .filter(Boolean)
              .join(" · ") || undefined
          }
        />
      </HubMetricGrid>

      <AssetRegisterWorkspace
        main={
          <AssetRegisterDirectory
            data={data}
            filters={{
              query: params.query,
              status: status ?? undefined,
              assetType: assetType ?? undefined,
              category: category ?? undefined,
              warranty: params.warranty,
              loan: params.loan,
              attention: attentionRequiredOnly ? "required" : undefined,
              page: params.page,
            }}
            previewQuery={keep.toString()}
            selectedId={preview?.id ?? null}
          />
        }
        aside={
          <AssetRegisterAside
            summary={summary}
            attention={attention}
            filters={listFilters}
          />
        }
        preview={
          preview ? (
            <AssetPreviewPanel asset={preview} closeHref={closeHref} canManage={access.can("edit")} />
          ) : null
        }
      />
    </PageShell>
  );
}