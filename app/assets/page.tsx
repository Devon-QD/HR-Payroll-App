import Link from "@/src/components/app/link";
import type { Metadata } from "next";
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  Download,
  EyeOff,
  Layers,
  Package,
  PackageOpen,
  Plus,
  ScanLine,
  UserRound,
  Wrench,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageShell } from "@/src/components/layout/page-shell";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageAlert } from "@/src/components/ui/page-alert";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { AssetCountFilters, type AssetCountFilter } from "@/src/modules/assets/components/asset-count-filters";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { AssetPreviewPanel } from "@/src/modules/assets/components/asset-preview-panel";
import { getAssetPreview } from "@/src/modules/assets/data/get-asset-preview";
import { getClassificationCounts } from "@/src/modules/assets/data/get-classification";
import { resolveRegisterTreeFilters } from "@/src/modules/assets/data/register-tree-filters";
import { sinceLabel, trendHint } from "@/src/modules/assets/lib/asset-trend";
import { getAssetMonthBaseline } from "@/src/modules/assets/services/asset-count-snapshot";
import { AssetRegisterSwitcher } from "@/src/modules/assets/components/asset-register-switcher";
import { getAssetRegisters, NO_REGISTER } from "@/src/modules/assets/data/get-asset-registers";
import { effectiveGroupId } from "@/src/modules/assets/authz/asset-scope";
import { canSubmitAssetDrafts, entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { registerLead } from "@/src/modules/assets/lib/asset-registers";
import { registerIcon } from "@/src/modules/assets/lib/register-icon";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { AssetRegisterDirectory } from "@/src/modules/assets/components/asset-register-directory";
import { AssetRegisterWorkspace } from "@/src/modules/assets/components/asset-register-workspace";
import {
  getAssetAttentionMetrics,
  getAssetRegisterSummary,
} from "@/src/modules/assets/data/get-asset-attention-metrics";
import { getAssetAssignOptions, getAssetRegister } from "@/src/modules/assets/data/get-assets";
import { canDeleteAssets } from "@/src/modules/assets/authz/can-delete-assets";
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
import { prisma } from "@/lib/prisma";
import { AssetRegisterGroups, AssetShowBy } from "@/src/modules/assets/components/asset-register-groups";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { RegisterPartTabs, RegisterSupplies, type RegisterPart } from "@/src/modules/assets/components/register-parts";
import { getRegisterSupplies } from "@/src/modules/assets/data/get-register-supplies";
import { listNotSeenIds } from "@/src/modules/assets/data/get-last-seen";
import { getRegisterGroups } from "@/src/modules/assets/data/get-register-groups";
import { parseAssetGroupBy } from "@/src/modules/assets/lib/register-groups";
import { NOT_SEEN_MONTHS } from "@/src/modules/assets/lib/asset-seen";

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
  /** Configured category id (with its sub-categories), or "none". */
  categoryId?: string;
  /** Stored location id (with everything inside it), or "none". */
  location?: string;
  /** Responsible department id (with its sub-departments), or "none". */
  department?: string;
  /** "old": nobody has seen it for six months. */
  seen?: string;
  /** Shown by place, person or department instead of a list. */
  show?: string;
  /** Asset register (management group id), or "none"; empty = every one the viewer may see. */
  register?: string;
  /** "equipment" or "supplies" of the open register; empty = both. */
  part?: string;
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
  const [access, params] = await Promise.all([requireAssetAccess("view"), searchParams]);
  const registers = await getAssetRegisters(access, params.register);
  const register = registers.current;
  const allSupplies = registers.tabs.length > 0 ? await getRegisterSupplies(await getStockAccess()) : [];
  const supplies = register ? allSupplies.filter((item) => item.registerId === register.id) : [];
  const part: RegisterPart = supplies.length === 0 ? "equipment" : params.part === "supplies" || params.part === "equipment" ? params.part : register?.count === 0 ? "supplies" : "all";
  const [attention, summary] = await Promise.all([
    getAssetAttentionMetrics(registers.where),
    getAssetRegisterSummary(registers.where),
  ]);
  const status = parseAssetStatus(params.status);
  const assetType = parseAssetType(params.assetType);
  const category = parseAssetCategory(params.category);
  const warranty = parseWarrantyFilter(params.warranty);
  const overdueLoansOnly = params.loan === "overdue";
  const attentionRequiredOnly = params.attention === "required";
  const page = parsePage(params.page);
  const [tree, toClassify] = await Promise.all([
    resolveRegisterTreeFilters(access.organizationId, params),
    access.can("edit") ? getClassificationCounts(access) : Promise.resolve(null),
  ]);

  const notSeenIds = await listNotSeenIds(access.organizationId);
  const notSeenOnly = params.seen === "old";
  const groupBy = parseAssetGroupBy(params.show);
  const listed = {
    register: registers.where,
    query: params.query,
    status,
    assetType,
    category,
    warrantyWithinDays: warranty.warrantyWithinDays,
    warrantyExpiredOnly: warranty.warrantyExpiredOnly,
    overdueLoansOnly,
    attentionRequiredOnly,
    ...tree.filters,
    notSeenIds: notSeenOnly ? notSeenIds : null,
  };
  const [loaded, notSeenCount, groups] = await Promise.all([
    getAssetRegister({ ...listed, page }),
    notSeenIds.length
      ? prisma.asset.count({ where: { AND: [{ id: { in: notSeenIds }, organizationId: access.organizationId, archivedAt: null }, access.where("view"), registers.where ?? {}] } })
      : Promise.resolve(0),
    groupBy ? getRegisterGroups(access.organizationId, listed, groupBy) : Promise.resolve(null),
  ]);
  // Which register each asset is in: shown when they are listed together, and used for the row icon.
  const tabById = new Map(registers.tabs.map((tab) => [tab.id, tab]));
  const data = {
    ...loaded,
    rows: loaded.rows.map((row) => {
      const tab = tabById.get(
        effectiveGroupId(
          { category: row.category, categoryDefinitionId: row.categoryDefinitionId ?? null, locationId: null, responsibleDepartmentId: null },
          access.groups,
        ) ?? "",
      );
      return { ...row, register: tab ? { code: tab.code, name: tab.name } : null };
    }),
  };
  const preview = params.asset ? await getAssetPreview(params.asset) : null;
  // Return or move in the panel uses the asset page's own assign form.
  const custodyOptions = preview && access.can("edit") ? await getAssetAssignOptions() : null;
  // Change since this month's snapshot (taken by the monthly job).
  const organizationId = await getSessionOrganizationId();
  // The snapshot is organisation-wide, so a trend against it would reveal
  // totals outside a scoped viewer's access: only whole-register viewers get it.
  const baseline =
    organizationId && access.canEverywhere("view") && !register
      ? await getAssetMonthBaseline(organizationId)
      : null;
  const since = baseline ? sinceLabel(baseline.takenAt) : null;
  const trend = (current: number, key: "total" | "assigned" | "available" | "inRepair" | "overdueLoans") =>
    trendHint(current, baseline?.[key], since) ?? undefined;

  const registerParam = register?.id;
  const exportQuery = new URLSearchParams();
  if (registerParam) exportQuery.set("register", registerParam);
  if (params.query) exportQuery.set("query", params.query);
  if (params.status) exportQuery.set("status", params.status);
  if (params.assetType) exportQuery.set("assetType", params.assetType);
  if (params.category) exportQuery.set("category", params.category);
  if (params.warranty) exportQuery.set("warranty", params.warranty);
  if (params.loan) exportQuery.set("loan", params.loan);
  if (params.attention) exportQuery.set("attention", params.attention);
  if (params.categoryId) exportQuery.set("categoryId", params.categoryId);
  if (params.location) exportQuery.set("location", params.location);
  if (params.department) exportQuery.set("department", params.department);
  if (notSeenOnly) exportQuery.set("seen", "old");
  const exportHref = `/assets/export${exportQuery.toString() ? `?${exportQuery}` : ""}`;

  const canAdd = canSubmitAssetDrafts(access);
  // Every other destination is a tab now (AssetSectionTabs).
  const addItems = entersAnyAsset(access)
    ? [{ key: "bulk-receive", label: "Bulk receive (several at once)", href: "/assets/receive" }]
    : [];
  if (canAdd) addItems.unshift({ key: "new", label: "New asset, with every detail", href: registerParam && registerParam !== NO_REGISTER ? `/assets/new?register=${encodeURIComponent(registerParam)}` : "/assets/new" });
  if (canAdd) addItems.push({ key: "list", label: "Add a list, or paste from Excel", href: "/assets/list" });
  if (access.can("assign")) addItems.push({ key: "counter", label: "Give out or take back", href: "/assets/inventory/quick" });
  if (access.can("assign")) addItems.push({ key: "deploy", label: "Deploy from store (several at once)", href: "/assets/deploy" });

  const listFilters = {
    query: params.query,
    status: params.status,
    assetType: params.assetType,
    category: params.category,
    warranty: params.warranty,
    loan: params.loan,
    attention: params.attention,
    categoryId: params.categoryId,
    location: params.location,
    department: params.department,
    register: registerParam,
    seen: notSeenOnly ? "old" : undefined,
    show: groupBy ?? undefined,
  };

  const tileQuery = { query: params.query, register: registerParam, show: groupBy ?? undefined };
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
    !params.categoryId &&
    !params.location &&
    !params.department &&
    !notSeenOnly &&
    !attentionRequiredOnly;
  const newHref = registerParam && registerParam !== NO_REGISTER ? `/assets/add?register=${encodeURIComponent(registerParam)}` : "/assets/add";
  // An open register offers its own categories only.
  const filterOptions =
    register && tree.options.categories
      ? {
          ...tree.options,
          categories: tree.options.categories.filter((option) =>
            register.id === NO_REGISTER
              ? option.value === "none" || !access.groups.definitionGroups.get(option.value)
              : access.groups.definitionGroups.get(option.value) === register.id,
          ),
        }
      : tree.options;
  const exportLabel = register ? "Export this register" : "Export";
  const reviewParts = [
    toClassify && toClassify.category > 0
      ? `${toClassify.category} asset${toClassify.category === 1 ? " has" : "s have"} no category`
      : null,
    toClassify && toClassify.department > 0
      ? `${toClassify.department} asset${toClassify.department === 1 ? " has" : "s have"} no responsible department`
      : null,
  ].filter(Boolean);
  const countItems: AssetCountFilter[] = [
    { key: "all", tone: "default", icon: Layers, label: "All", count: summary.totalCount, href: buildListFilterUrl("/assets", tileQuery), active: totalActive, hint: trend(summary.totalCount, "total") },
    { key: "assigned", tone: "info", icon: UserRound, label: "Assigned", count: summary.statusCounts.ASSIGNED, href: buildListFilterUrl("/assets", { ...tileQuery, status: "ASSIGNED" }), active: status === "ASSIGNED" && !attentionRequiredOnly, hint: trend(summary.statusCounts.ASSIGNED, "assigned") },
    { key: "available", tone: "success", icon: PackageOpen, label: "Available", count: summary.statusCounts.AVAILABLE, href: buildListFilterUrl("/assets", { ...tileQuery, status: "AVAILABLE" }), active: status === "AVAILABLE" && !attentionRequiredOnly, hint: trend(summary.statusCounts.AVAILABLE, "available") },
    { key: "repair", tone: "warning", icon: Wrench, label: "In repair", count: summary.statusCounts.IN_REPAIR, href: buildListFilterUrl("/assets", { ...tileQuery, status: "IN_REPAIR" }), active: status === "IN_REPAIR" && !attentionRequiredOnly, hint: trend(summary.statusCounts.IN_REPAIR, "inRepair"), attention: true },
    { key: "overdue", tone: "danger", icon: CalendarClock, label: "Overdue loans", count: attention.overdueLoanCount, href: buildListFilterUrl("/assets", { ...tileQuery, loan: "overdue" }), active: overdueLoansOnly, hint: trend(attention.overdueLoanCount, "overdueLoans"), attention: true },
    { key: "attention", tone: "warning", icon: AlertTriangle, label: "Needs attention", count: summary.attentionRequiredCount, href: buildListFilterUrl("/assets", { ...tileQuery, attention: "required" }), active: attentionRequiredOnly, hint: "Warranty expired or ending within 90 days, or a loan overdue", attention: true },
    ...(notSeenCount > 0 || notSeenOnly
      ? [{ key: "not-seen", tone: "warning" as const, icon: EyeOff, label: `Not seen for ${NOT_SEEN_MONTHS} months`, count: notSeenCount, href: buildListFilterUrl("/assets", { ...tileQuery, seen: "old" }), active: notSeenOnly, hint: "Not given out, taken back, moved, verified or marked as seen", attention: true }]
      : []),
  ];

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title={register?.name ?? "Asset register"}
        description={
          register
            ? (register.description ?? "Who holds each asset and where it is.")
            : registers.seesAll || registers.tabs.length === 0
              ? "Company equipment, who holds it and where it is."
              : "The registers you look after."
        }
        icon={register ? registerIcon(register.code) : Package}
        actions={
          <div className={ASSETS_HEADER_ACTIONS_SLOT_CLASS}>
            <PageActionsEnd>
              <Button
                variant="outline"
                size="icon"
                nativeButton={false}
                aria-label="Find by tag or QR"
                title="Find by tag or QR"
                render={<Link href="/assets/by-tag" />}
              >
                <ScanLine />
              </Button>
              <Button variant="outline" className="hidden sm:inline-flex" nativeButton={false} render={<Link href={exportHref} />}>
                <Download />
                {exportLabel}
              </Button>
              {canAdd ? (
                <span className="inline-flex items-center">
                  <Button nativeButton={false} render={<Link href={newHref} />}>
                    <Plus />
                    Add
                  </Button>
                  <OverflowMenu
                    label="More ways to add assets"
                    items={addItems}
                    trigger={<ChevronDown aria-hidden className="size-4" />}
                  />
                </span>
              ) : null}
            </PageActionsEnd>
          </div>
        }
      />
      <AssetSectionTabs access={access} current="register" />
      <AssetRegisterSwitcher
        tabs={registers.tabs.map((tab) => ({ ...tab, count: tab.count + allSupplies.filter((item) => item.registerId === tab.id).length }))}
        currentId={registerParam ?? null}
        allLabel={registers.seesAll ? "Everything" : "All mine"}
      />

      {register ? <RegisterPartTabs registerId={register.id} current={part} equipment={register.count} supplies={supplies.length} /> : null}

      {reviewParts.length > 0 ? (
        <PageAlert severity="warning" title={`${reviewParts.join("; ")}.`} data-testid="asset-review-banner">
          Assets registered before categories and departments existed need a quick check.{" "}
          <Link href="/assets/setup/classify" className="font-medium underline underline-offset-2">
            Review them in Classify records
          </Link>
        </PageAlert>
      ) : null}

      {part === "supplies" ? (
        <RegisterSupplies items={supplies} />
      ) : (
      <>
      <AssetCountFilters items={countItems} variant="strip" />
      <AssetShowBy current={groupBy} hrefFor={(by) => buildListFilterUrl("/assets", { ...listFilters, show: by ?? undefined })} />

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
              ...tree.applied,
              register: registerParam,
              seen: notSeenOnly ? "old" : undefined,
              show: groupBy ?? undefined,
              page: params.page,
            }}
            grouped={
              groups && groupBy ? (
                <AssetRegisterGroups groups={groups} by={groupBy} hrefFor={(assetId) => `/assets?${keep.toString() ? `${keep.toString()}&` : ""}asset=${encodeURIComponent(assetId)}`} />
              ) : null
            }
            filterOptions={filterOptions}
            lastColumn={register ? registerLead(register.code) : registers.tabs.length > 0 ? "register" : "warranty"}
            showTypeFilter={!register || registerLead(register.code) === "warranty"}
            previewQuery={keep.toString()}
            selectedId={preview?.id ?? null}
            bulk={{ canExport: access.can("export"), canMove: access.can("edit"), canDelete: canDeleteAssets(access.capabilities) }}
            empty={
              summary.totalCount === 0 && !params.query ? (
                <HubEmptyState
                  message={canAdd ? "No assets yet. Press Add to enter the first." : "No assets have been added yet."}
                  action={
                    canAdd ? (
                      <Button nativeButton={false} render={<Link href={newHref} />}>
                        <Plus />
                        Add
                      </Button>
                    ) : undefined
                  }
                />
              ) : undefined
            }
          />
        }
        preview={
          preview ? (
            <AssetPreviewPanel
              asset={preview}
              closeHref={closeHref}
              canManage={access.can("edit")}
              custodyOptions={custodyOptions}
              returnTo={`/assets?${keep.toString() ? `${keep.toString()}&` : ""}asset=${encodeURIComponent(preview.id)}`}
            />
          ) : null
        }
      />
      {part === "all" && !preview ? <RegisterSupplies items={supplies} /> : null}
      </>
      )}
    </PageShell>
  );
}