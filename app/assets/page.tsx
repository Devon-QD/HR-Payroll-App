import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AlertTriangle, Boxes, CalendarClock, ChevronDown, EyeOff, Hand, Layers, Package, PackageOpen, PackageX, Plus, UserRound, Wrench } from "lucide-react";

import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import Link from "@/src/components/app/link";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { PageAlert } from "@/src/components/ui/page-alert";
import { buildListFilterUrl } from "@/src/lib/list-filter-url";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { canSubmitAssetDrafts, entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { effectiveGroupId } from "@/src/modules/assets/authz/asset-scope";
import { canDeleteAssets } from "@/src/modules/assets/authz/can-delete-assets";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { AssetCountFilters, type AssetCountFilter } from "@/src/modules/assets/components/asset-count-filters";
import { AssetPreviewPanel } from "@/src/modules/assets/components/asset-preview-panel";
import { AssetRegisterDirectory, type SupplyRow } from "@/src/modules/assets/components/asset-register-directory";
import { AssetRegisterGroups, AssetShowBy } from "@/src/modules/assets/components/asset-register-groups";
import { AssetRegisterWorkspace } from "@/src/modules/assets/components/asset-register-workspace";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { findAssetByLookupQuery } from "@/src/modules/assets/data/find-asset-by-lookup";
import { getAssetActions } from "@/src/modules/assets/data/get-asset-actions";
import { getAssetAttentionMetrics, getAssetRegisterSummary } from "@/src/modules/assets/data/get-asset-attention-metrics";
import { getAssetPreview } from "@/src/modules/assets/data/get-asset-preview";
import { getAssetRegisters, NO_REGISTER } from "@/src/modules/assets/data/get-asset-registers";
import { getAssetRegister, listAssetRegisterNames, REGISTER_PAGE_SIZE, type AssetRegisterData } from "@/src/modules/assets/data/get-assets";
import { getClassificationCounts } from "@/src/modules/assets/data/get-classification";
import { getResourceHistory } from "@/src/modules/assets/data/get-resource-history";
import { listNotSeenIds, loadLastSeen } from "@/src/modules/assets/data/get-last-seen";
import { getRegisterGroups } from "@/src/modules/assets/data/get-register-groups";
import { getSupplyList } from "@/src/modules/assets/data/get-register-supplies";
import { resolveRegisterTreeFilters } from "@/src/modules/assets/data/register-tree-filters";
import { filterSupplies, mixPage, needsSupply, parseSupplyLevel, partFor, supplyByCode } from "@/src/modules/assets/lib/all-items";
import { parseAssetCategory, parseAssetStatus, parseAssetType } from "@/src/modules/assets/lib/asset-enums";
import { normalizeAssetLookupQuery } from "@/src/modules/assets/lib/asset-lookup";
import { registerLead } from "@/src/modules/assets/lib/asset-registers";
import { NOT_SEEN_MONTHS } from "@/src/modules/assets/lib/asset-seen";
import { sinceLabel, trendHint } from "@/src/modules/assets/lib/asset-trend";
import { ASSETS_HEADER_ACTIONS_SLOT_CLASS, ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { parseAssetGroupBy } from "@/src/modules/assets/lib/register-groups";
import { registerIcon } from "@/src/modules/assets/lib/register-icon";
import { getAssetMonthBaseline } from "@/src/modules/assets/services/asset-count-snapshot";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { IssueShortcut } from "@/src/modules/inventory/components/issue-shortcut";
import { StockGettingStarted } from "@/src/modules/inventory/components/stock-getting-started";
import { StockItemPanel } from "@/src/modules/inventory/components/stock-item-panel";
import { categoryChain, getItemDetail, listStockLocations, listUnits } from "@/src/modules/inventory/data/get-inventory";
import { getItemActions } from "@/src/modules/inventory/data/get-item-actions";
import { getStockAccess, inventoryNavAccess } from "@/src/modules/inventory/data/inventory-access";

export const metadata: Metadata = { title: "All items" };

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
  /** Supply open in the side panel. */
  item?: string;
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
  /** "equipment" or "supplies" only; empty = both. */
  part?: string;
  /** Supplies: "attention", "low", "out" or "archived". */
  stock?: string;
  /** Supplies: the kind (with every kind under it). */
  stockCategory?: string;
}>;

function parseWarrantyFilter(value: string | undefined): { warrantyWithinDays: number | null; warrantyExpiredOnly: boolean } {
  if (value === "expired") return { warrantyWithinDays: null, warrantyExpiredOnly: true };
  if (value === "30" || value === "60" || value === "90") return { warrantyWithinDays: Number(value), warrantyExpiredOnly: false };
  return { warrantyWithinDays: null, warrantyExpiredOnly: false };
}

function parsePage(value: string | undefined): number {
  const page = Number(value);
  return Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
}

const NO_EQUIPMENT: AssetRegisterData = { rows: [], totalCount: 0, page: 1, pageSize: REGISTER_PAGE_SIZE, totalPages: 1 };

/** Everything the viewer may see: equipment one by one and supplies by quantity, in one list with one side panel. */
export default async function AllItemsPage({ searchParams }: { searchParams: SearchParams }) {
  if (!(await getUserCapabilities())) redirect("/login");
  const [enabled, assetAccess, stock, params] = await Promise.all([isFeatureEnabled("assets"), getAssetAccess(), getStockAccess(), searchParams]);
  const access = assetAccess?.can("view") ? assetAccess : null;
  const organizationId = access?.organizationId ?? stock?.organizationId;
  if (!enabled || !organizationId) notFound();

  const level = parseSupplyLevel(params.stock);
  const [registers, supplyList] = await Promise.all([access ? getAssetRegisters(access, params.register) : null, getSupplyList(stock, level === "archived")]);
  const register = registers?.current ?? null;
  const registerId = register?.id;
  const inRegister = filterSupplies(supplyList.items, { registerId });
  const has = { equipment: access !== null && (register?.count !== 0 || inRegister.length === 0), supplies: stock !== null && (inRegister.length > 0 || !access || level === "archived") };
  const part = partFor(params, has);

  const status = parseAssetStatus(params.status);
  const assetType = parseAssetType(params.assetType);
  const category = parseAssetCategory(params.category);
  const overdueLoansOnly = params.loan === "overdue";
  const attentionRequiredOnly = params.attention === "required";
  const notSeenOnly = params.seen === "old";
  const page = parsePage(params.page);
  const groupBy = part === "equipment" ? parseAssetGroupBy(params.show) : null;
  const [tree, toClassify, attention, summary, notSeenIds, baseline] = await Promise.all([
    resolveRegisterTreeFilters(organizationId, params),
    access?.can("edit") ? getClassificationCounts(access) : null,
    access && registers ? getAssetAttentionMetrics(registers.where) : null,
    access && registers ? getAssetRegisterSummary(registers.where) : null,
    access ? listNotSeenIds(organizationId) : [],
    // The snapshot is organisation-wide, so a trend against it would reveal totals outside a scoped viewer's access.
    access?.canEverywhere("view") && !register ? getAssetMonthBaseline(organizationId) : null,
  ]);
  const listed = {
    register: registers?.where,
    query: params.query,
    status,
    assetType,
    category,
    ...parseWarrantyFilter(params.warranty),
    overdueLoansOnly,
    attentionRequiredOnly,
    ...tree.filters,
    notSeenIds: notSeenOnly ? notSeenIds : null,
  };
  const supplies =
    part === "equipment"
      ? []
      : filterSupplies(inRegister, {
          query: params.query,
          level,
          locationIds: tree.filters.locationIds,
          locationNotSet: tree.filters.locationNotSet,
          categoryIds: params.stockCategory ? supplyList.categories.filter((row) => categoryChain(row.id, supplyList.categories).includes(params.stockCategory!)).map((row) => row.id) : null,
        });

  // Equipment alone is paged by the database; with supplies in it, both are paged together by name.
  const mixed = part === "equipment" ? null : mixPage(part === "all" ? await listAssetRegisterNames(listed) : [], supplies, page, REGISTER_PAGE_SIZE);
  const pageIds = mixed?.rows.filter((row) => row.kind === "asset").map((row) => row.id) ?? [];
  const [loaded, notSeenCount, groups] = await Promise.all([
    !mixed ? getAssetRegister({ ...listed, page }) : pageIds.length ? getAssetRegister({ register: registers?.where, ids: pageIds, pageSize: REGISTER_PAGE_SIZE }) : NO_EQUIPMENT,
    access && notSeenIds.length
      ? prisma.asset.count({ where: { AND: [{ id: { in: notSeenIds }, organizationId, archivedAt: null }, access.where("view"), registers?.where ?? {}] } })
      : 0,
    groupBy ? getRegisterGroups(organizationId, listed, groupBy) : null,
  ]);
  // Which register each asset is in: shown when they are listed together, and used for the row icon.
  const tabById = new Map(registers?.tabs.map((tab) => [tab.id, tab]));
  const data = {
    ...loaded,
    rows: loaded.rows.map((row) => {
      const tab = access
        ? tabById.get(effectiveGroupId({ category: row.category, categoryDefinitionId: row.categoryDefinitionId ?? null, locationId: null, responsibleDepartmentId: null }, access.groups) ?? "")
        : undefined;
      return { ...row, register: tab ? { code: tab.code, name: tab.name } : null };
    }),
  };
  const assetRow = new Map(data.rows.map((row) => [row.id, row]));
  const supplyRow = new Map<string, SupplyRow>(supplies.map((supply) => [supply.id, { id: supply.id, supply }]));

  // A scanned or fully typed code opens its item beside the list.
  const code = params.asset || params.item ? "" : normalizeAssetLookupQuery(params.query);
  const scanned = code && access ? await findAssetByLookupQuery(code) : null;
  const scannedSupply = code && !scanned ? supplyByCode(supplyList.items, code) : null;
  const assetId = params.asset ?? scanned?.id;
  const itemId = assetId ? undefined : (params.item ?? scannedSupply?.id);
  const [preview, picked] = await Promise.all([
    assetId && access ? getAssetPreview(assetId) : null,
    itemId && stock ? getItemDetail(organizationId, itemId, stock.within("inventory.view")) : null,
  ]);
  const [actions, seen, happened, itemActions] = await Promise.all([
    preview && access ? getAssetActions(access, preview.id) : null,
    preview ? loadLastSeen([preview.id]) : null,
    preview && access ? getResourceHistory(organizationId, { assetId: preview.id }, { assets: access.where("view"), stock: stock?.within("inventory.view"), take: 6 }) : null,
    picked && stock ? getItemActions(stock, picked) : null,
  ]);

  const listFilters = {
    query: params.query,
    status: status ?? undefined,
    assetType: assetType ?? undefined,
    category: category ?? undefined,
    warranty: params.warranty,
    loan: params.loan,
    attention: attentionRequiredOnly ? "required" : undefined,
    ...tree.applied,
    register: registerId,
    seen: notSeenOnly ? "old" : undefined,
    show: groupBy ?? undefined,
    part: params.part === part ? part : undefined,
    stock: part === "equipment" ? undefined : (level ?? undefined),
    stockCategory: part === "supplies" ? params.stockCategory : undefined,
  };
  // The list's own address, so opening and closing the panel keeps filters and page.
  const keep = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...listFilters, page: params.page })) if (value) keep.set(key, value);
  const withPanel = (key: "asset" | "item", id: string) => {
    const next = new URLSearchParams(keep);
    next.set(key, id);
    return `/assets?${next}`;
  };
  // Opened by its code: closing also clears the code, or it would open again.
  const closing = new URLSearchParams(keep);
  if (scanned || scannedSupply) closing.delete("query");
  const closeHref = closing.size ? `/assets?${closing}` : "/assets";

  const tab = (patch: Record<string, string | undefined>) => buildListFilterUrl("/assets", { query: params.query, register: registerId, location: tree.applied.location, show: patch.part === "supplies" || !patch.status ? undefined : (groupBy ?? undefined), ...patch });
  const since = baseline ? sinceLabel(baseline.takenAt) : null;
  const trend = (current: number, key: "total" | "assigned" | "available" | "inRepair" | "overdueLoans") => trendHint(current, baseline?.[key], since) ?? undefined;
  const equipmentCount = summary?.totalCount ?? 0;
  const low = level === "archived" ? 0 : inRegister.filter(needsSupply).length;
  const plainEquipment = part === "equipment" && !status && !overdueLoansOnly && !attentionRequiredOnly && !notSeenOnly;
  const both = has.equipment && has.supplies;
  const tabs: AssetCountFilter[] = [
    ...(both ? [{ key: "all", label: "Everything", count: equipmentCount + inRegister.length, href: tab({}), active: part === "all", icon: Layers, tone: "default" as const }] : []),
    ...(has.equipment ? [{ key: "equipment", label: "Equipment", count: equipmentCount, href: tab({ part: both ? "equipment" : undefined }), active: plainEquipment, icon: Package, tone: "default" as const, hint: trend(equipmentCount, "total") }] : []),
    ...(has.supplies ? [{ key: "supplies", label: "Supplies", count: inRegister.length, href: tab({ part: both ? "supplies" : undefined }), active: part === "supplies" && !level, icon: Boxes, tone: "default" as const }] : []),
    ...(has.equipment && summary && attention
      ? [
          { key: "assigned", label: "With someone", count: summary.statusCounts.ASSIGNED, href: tab({ status: "ASSIGNED" }), active: status === "ASSIGNED", icon: UserRound, tone: "info" as const, hint: trend(summary.statusCounts.ASSIGNED, "assigned") },
          { key: "available", label: "Ready", count: summary.statusCounts.AVAILABLE, href: tab({ status: "AVAILABLE" }), active: status === "AVAILABLE", icon: PackageOpen, tone: "success" as const, hint: trend(summary.statusCounts.AVAILABLE, "available") },
          { key: "repair", label: "In repair", count: summary.statusCounts.IN_REPAIR, href: tab({ status: "IN_REPAIR" }), active: status === "IN_REPAIR", icon: Wrench, tone: "warning" as const, hint: trend(summary.statusCounts.IN_REPAIR, "inRepair"), attention: true },
          // These only appear while there is something in them.
          ...(attention.overdueLoanCount > 0 || overdueLoansOnly
            ? [{ key: "overdue", label: "Overdue loans", count: attention.overdueLoanCount, href: tab({ loan: "overdue" }), active: overdueLoansOnly, icon: CalendarClock, tone: "danger" as const, hint: trend(attention.overdueLoanCount, "overdueLoans"), attention: true }]
            : []),
          ...(summary.attentionRequiredCount > 0 || attentionRequiredOnly
            ? [{ key: "attention", label: "Warranty or loan", count: summary.attentionRequiredCount, href: tab({ attention: "required" }), active: attentionRequiredOnly, icon: AlertTriangle, tone: "warning" as const, hint: "Warranty expired or ending within 90 days, or a loan overdue", attention: true }]
            : []),
          ...(notSeenCount > 0 || notSeenOnly
            ? [{ key: "not-seen", label: `Not seen for ${NOT_SEEN_MONTHS} months`, count: notSeenCount, href: tab({ seen: "old" }), active: notSeenOnly, icon: EyeOff, tone: "warning" as const, hint: "Not given out, taken back, moved, verified or marked as seen", attention: true }]
            : []),
        ]
      : []),
    ...(has.supplies && (low > 0 || level === "attention") ? [{ key: "low", label: "Low or out", count: low, href: tab({ part: both ? "supplies" : undefined, stock: "attention" }), active: level === "attention", icon: PackageX, tone: "danger" as const, attention: true }] : []),
  ];

  const realRegister = registerId && registerId !== NO_REGISTER ? `?register=${encodeURIComponent(registerId)}` : "";
  const canDraft = access !== null && canSubmitAssetDrafts(access);
  const makesItems = stock?.can("inventory.items.manage") ?? false;
  const receives = stock?.can("inventory.receive") ?? false;
  const canAdd = canDraft || makesItems || receives;
  const givesOut = Boolean(access?.can("assign") || stock?.can("inventory.issue"));
  const exportQuery = new URLSearchParams(keep);
  for (const key of ["page", "part", "show", "stock", "stockCategory"]) exportQuery.delete(key);
  const more = [
    ...(canDraft ? [{ key: "new", label: "New equipment, with every detail", href: `/assets/new${realRegister}` }] : []),
    ...(canDraft ? [{ key: "list", label: "Equipment from a list, or paste from Excel", href: "/assets/list" }] : []),
    ...(access && entersAnyAsset(access) ? [{ key: "bulk-receive", label: "Several of the same equipment", href: "/assets/receive" }] : []),
    ...(makesItems ? [{ key: "new-supply", label: "New supply, with every detail", href: "/assets/inventory/items/new" }, { key: "supply-list", label: "Supplies from a list, or paste from Excel", href: "/assets/inventory/items/list" }] : []),
    ...(access?.can("assign") ? [{ key: "deploy", label: "Give out several at once", href: "/assets/deploy" }] : []),
    ...(access?.can("export") && part !== "supplies" ? [{ key: "export", label: "Download equipment in Excel", href: `/assets/export${exportQuery.size ? `?${exportQuery}` : ""}` }] : []),
  ];

  const toCheck = [
    toClassify && toClassify.category > 0 ? `${toClassify.category} asset${toClassify.category === 1 ? " has" : "s have"} no category` : null,
    toClassify && toClassify.department > 0 ? `${toClassify.department} asset${toClassify.department === 1 ? " has" : "s have"} no responsible department` : null,
  ].filter(Boolean);
  const [units, stores] = stock && part === "supplies" && supplyList.items.length === 0 && !level ? await Promise.all([listUnits(organizationId), listStockLocations(organizationId)]) : [null, null];

  // An open register offers its own categories only.
  const filterOptions = {
    ...tree.options,
    categories:
      register && access && tree.options.categories
        ? tree.options.categories.filter((option) =>
            register.id === NO_REGISTER ? option.value === "none" || !access.groups.definitionGroups.get(option.value) : access.groups.definitionGroups.get(option.value) === register.id,
          )
        : tree.options.categories,
    registers: (registers?.tabs ?? []).length > 1 ? registers!.tabs.map((row) => ({ value: row.id, label: row.name })) : [],
    supplyCategories: supplyList.categories.map((row) => ({ value: row.id, label: row.path })),
  };
  const lead = register ? registerLead(register.code) : (registers?.tabs.length ?? 0) > 0 ? "register" : "warranty";
  const nothingYet = equipmentCount + inRegister.length === 0 && !params.query && !level;

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PhonePageMenu />
      <PageHeader
        title={register?.name ?? "All items"}
        description={register ? (register.description ?? "Everything in this register, who has it and where it is.") : access && !registers?.seesAll && (registers?.tabs.length ?? 0) > 0 ? "Everything in the registers you look after." : "Equipment and supplies, who has them, how many are left and where they are."}
        icon={register ? registerIcon(register.code) : Boxes}
        actions={
          <div className={ASSETS_HEADER_ACTIONS_SLOT_CLASS}>
            <PageActionsEnd>
              {givesOut ? (
                <Button variant="outline" nativeButton={false} render={<Link href="/assets/inventory/quick" />} data-testid="items-give-out">
                  <Hand />
                  Give out
                </Button>
              ) : null}
              {canAdd ? (
                <Button nativeButton={false} render={<Link href={`/assets/add${canDraft ? realRegister : ""}`} />}>
                  <Plus />
                  Add
                </Button>
              ) : null}
              {more.length ? <OverflowMenu label="More for items" items={more} trigger={<ChevronDown aria-hidden className="size-4" />} /> : null}
              <IssueShortcut enabled={givesOut} />
            </PageActionsEnd>
          </div>
        }
      />
      <div className="hidden md:contents">
        <AssetSectionTabs access={access ?? inventoryNavAccess(stock!)} current="register" />
      </div>

      {toCheck.length > 0 ? (
        <PageAlert severity="warning" title={`${toCheck.join("; ")}.`} data-testid="asset-review-banner">
          Assets registered before categories and departments existed need a quick check.{" "}
          <Link href="/assets/setup/classify" className="font-medium underline underline-offset-2">
            Review them in Classify records
          </Link>
        </PageAlert>
      ) : null}
      {stock && units && stores ? <StockGettingStarted access={stock} hasCategories={supplyList.categories.length > 0} hasUnits={units.length > 0} hasLocations={stores.length > 0} hasItems={false} /> : null}

      <AssetCountFilters items={tabs} variant="strip" ariaLabel="Show items" />

      <AssetRegisterWorkspace
        main={
          <AssetRegisterDirectory
            data={data}
            mixed={
              mixed
                ? { ...mixed, part, rows: mixed.rows.flatMap((row) => (row.kind === "asset" ? (assetRow.get(row.id) ?? []) : (supplyRow.get(row.id) ?? []))) }
                : { part, rows: data.rows, total: data.totalCount, page: data.page, totalPages: data.totalPages }
            }
            filters={{ ...listFilters, page: params.page }}
            showBy={part === "equipment" ? <AssetShowBy current={groupBy} hrefFor={(by) => buildListFilterUrl("/assets", { ...listFilters, show: by ?? undefined })} /> : null}
            grouped={groups && groupBy ? <AssetRegisterGroups groups={groups} by={groupBy} hrefFor={(id) => withPanel("asset", id)} /> : null}
            filterOptions={filterOptions}
            lastColumn={part === "supplies" && register ? "nextService" : lead}
            showTypeFilter={!register || registerLead(register.code) === "warranty"}
            previewQuery={keep.toString()}
            selectedId={preview?.id ?? picked?.item.id ?? null}
            bulk={access ? { canExport: access.can("export"), canMove: access.can("edit"), canDelete: canDeleteAssets(access.capabilities) } : null}
            empty={
              nothingYet ? (
                <HubEmptyState
                  message={canAdd ? "Nothing here yet. Press Add to enter the first." : "Nothing has been added yet."}
                  action={
                    canAdd ? (
                      <Button nativeButton={false} render={<Link href={`/assets/add${canDraft ? realRegister : ""}`} />}>
                        <Plus />
                        Add
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <HubEmptyState message="Nothing matches. Change the search or filters." />
              )
            }
          />
        }
        preview={
          preview && access ? (
            <AssetPreviewPanel asset={preview} closeHref={closeHref} canManage={actions?.can.move ?? false} canMarkSeen={actions?.canMarkSeen ?? false} actions={actions} events={happened?.events ?? []} lastSeen={seen?.get(preview.id) ?? null} returnTo={withPanel("asset", preview.id)} />
          ) : picked && stock && itemActions ? (
            <StockItemPanel detail={picked} actions={itemActions} closeHref={closeHref} access={stock} />
          ) : null
        }
      />
    </PageShell>
  );
}
