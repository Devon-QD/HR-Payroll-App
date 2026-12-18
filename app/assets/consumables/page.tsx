import type { Metadata } from "next";
import { AlertTriangle, Boxes, ClipboardList, PackageMinus, PackageOpen, PackageX, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { AssetCountFilters } from "@/src/modules/assets/components/asset-count-filters";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { ConsumablesActions } from "@/src/modules/consumables/components/consumables-actions";
import {
  CoverBadge,
  formatMoney,
  ItemName,
  LevelBar,
  LevelLegend,
  StockStatusBadge,
} from "@/src/modules/consumables/components/consumables-ui";
import { MovementList } from "@/src/modules/consumables/components/movement-list";
import { StarterCategoriesButton } from "@/src/modules/consumables/components/setup-forms";
import { consumablesNavAccess, requireConsumablesView } from "@/src/modules/consumables/data/consumables-access";
import { getConsumablesOverview, getStockFormOptions, type ItemFacts } from "@/src/modules/consumables/data/get-consumables";
import { quantityLabel } from "@/src/modules/consumables/lib/consumable-rules";

export const metadata: Metadata = { title: "Consumables" };
export const dynamic = "force-dynamic";

type Search = Promise<{ category?: string; status?: string; store?: string; q?: string; issueTo?: string; kit?: string }>;

const STATUS_FILTERS = ["low", "out", "reorder"] as const;

export default async function ConsumablesPage({ searchParams }: { searchParams: Search }) {
  const [access, params] = await Promise.all([requireConsumablesView(), searchParams]);
  const [overview, options] = await Promise.all([
    getConsumablesOverview(access.organizationId),
    access.canManage ? getStockFormOptions(access.organizationId) : Promise.resolve(null),
  ]);
  const { items, categories, stores, kpis } = overview;

  const q = params.q?.trim().toLowerCase() ?? "";
  const status = STATUS_FILTERS.find((s) => s === params.status);
  const store = stores.find((s) => s.locationId === params.store) ?? null;
  const rows = items.filter((item) => {
    if (params.category && item.categoryId !== params.category) return false;
    if (q && ![item.name, item.partNumber, item.barcode, item.categoryName].some((v) => v?.toLowerCase().includes(q))) return false;
    const inStore = store ? item.stores.filter((s) => s.locationId === store.locationId) : item.stores;
    if (status === "low") return inStore.some((s) => s.status === "low");
    if (status === "out") return !item.vendorSupplied && (inStore.length === 0 || inStore.some((s) => s.status === "out"));
    if (status === "reorder") return inStore.some((s) => s.reorder);
    return true;
  });
  const view = (item: ItemFacts) => {
    if (!store) return { onHand: item.onHand, status: item.status, levels: item.stores.length === 1 ? item.stores[0].levels : null, onOrder: item.onOrder };
    const s = item.stores.find((x) => x.locationId === store.locationId);
    return { onHand: s?.onHand ?? 0, status: s?.status ?? ("out" as const), levels: s?.levels ?? null, onOrder: s?.onOrder ?? 0 };
  };
  const href = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = { category: params.category, status: params.status, store: params.store, q: params.q, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const s = next.toString();
    return s ? `/assets/consumables?${s}` : "/assets/consumables";
  };
  const change = kpis.lastMonthValue > 0 ? Math.round(((kpis.issuedValue - kpis.lastMonthValue) / kpis.lastMonthValue) * 100) : null;

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Consumables"
        description="Toner, paper and other supplies: what is on the shelf, what machines use, and what needs ordering."
        icon={PackageOpen}
        actions={
          options ? (
            <ConsumablesActions
              options={options}
              openIssue={Boolean(params.issueTo || params.kit)}
              issue={params.issueTo || params.kit ? { target: params.issueTo ? "PERSON" : undefined, employeeId: params.issueTo, kitId: params.kit } : undefined}
              menu={[
                { key: "new", label: "Add an item", href: "/assets/consumables/new", separatorBefore: true },
                { key: "reorder", label: "Reorder list", href: "/assets/consumables/reorder" },
                { key: "counts", label: "Stock counts", href: "/assets/consumables/counts" },
                { key: "movements", label: "All movements", href: "/assets/consumables/movements" },
                { key: "usage", label: "Usage report", href: "/reports/assets/consumables-usage", separatorBefore: true },
                { key: "setup", label: "Setup", href: "/assets/consumables/setup" },
              ]}
            />
          ) : (
            <Button variant="outline" nativeButton={false} render={<Link href="/assets/consumables/movements" />}>
              All movements
            </Button>
          )
        }
      />
      <AssetSectionTabs access={consumablesNavAccess(access)} current="consumables" />

      {categories.length === 0 || stores.length === 0 ? (
        <GettingStarted canManage={access.canManage} hasCategories={categories.length > 0} hasStores={stores.length > 0} />
      ) : null}

      <AssetCountFilters
        variant="strip"
        ariaLabel="Filter supplies"
        items={[
          { key: "all", label: "Items", count: kpis.items, href: href({ status: undefined }), active: !status, icon: Boxes, tone: "default" },
          { key: "low", label: "Low", count: kpis.low, href: href({ status: "low" }), active: status === "low", icon: AlertTriangle, tone: "warning", attention: true },
          { key: "out", label: "Out", count: kpis.out, href: href({ status: "out" }), active: status === "out", icon: PackageX, tone: "danger", attention: true },
          { key: "reorder", label: "To reorder", count: kpis.reorder, href: href({ status: "reorder" }), active: status === "reorder", icon: ClipboardList, tone: "info", attention: true },
          {
            key: "issued",
            label: `Issued this month · ${formatMoney(kpis.issuedValue, true)}${change === null ? "" : ` (${change > 0 ? "+" : ""}${change}% vs last)`}`,
            count: kpis.issuedUnits,
            href: "/assets/consumables/movements?kind=ISSUE",
            active: false,
            icon: PackageMinus,
            tone: "success",
          },
          { key: "value", label: `On the shelf · ${formatMoney(kpis.stockValue, true)}`, count: kpis.items ? items.reduce((n, i) => n + Math.max(0, i.onHand), 0) : 0, href: href({}), active: false, icon: Wallet, tone: "default" },
        ]}
      />

      {access.canManage && kpis.reorder > 0 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-info/30 bg-info-bg px-4 py-2.5 text-sm">
          <span>
            <span className="font-semibold">{kpis.reorder}</span> line{kpis.reorder === 1 ? " has" : "s have"} reached the reorder point.
          </span>
          <Button size="sm" nativeButton={false} render={<Link href="/assets/consumables/reorder" />}>
            Open the reorder list
          </Button>
        </div>
      ) : null}

      <form className="mt-4 flex flex-wrap items-center gap-2" action="/assets/consumables">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <input
          name="q"
          defaultValue={params.q ?? ""}
          placeholder="Search name, part number or barcode"
          aria-label="Search supplies"
          className="h-9 min-w-64 flex-1 rounded-md border border-input bg-card px-3 text-sm sm:max-w-sm"
        />
        <select name="category" defaultValue={params.category ?? ""} aria-label="Category" className="h-9 rounded-md border border-input bg-card px-3 text-sm">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {stores.length > 1 ? (
          <select name="store" defaultValue={params.store ?? ""} aria-label="Store" className="h-9 rounded-md border border-input bg-card px-3 text-sm">
            <option value="">All stores</option>
            {stores.map((s) => (
              <option key={s.locationId} value={s.locationId}>
                {s.name}
              </option>
            ))}
          </select>
        ) : null}
        <Button type="submit" variant="outline">
          Show
        </Button>
        {params.q || params.category || params.store || status ? (
          <Button variant="ghost" nativeButton={false} render={<Link href="/assets/consumables" />}>
            Clear
          </Button>
        ) : null}
      </form>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-2">
          <DataTable
            caption="Supplies"
            rows={rows}
            getRowId={(item) => item.id}
            rowHref={(item) => `/assets/consumables/${item.id}`}
            rowLabel={(item) => `Open ${item.name}`}
            empty={
              <EmptyState
                variant="dashed"
                description={
                  items.length === 0
                    ? access.canManage
                      ? "No supplies yet. Add the first item, then receive stock into a store."
                      : "No supplies have been set up yet."
                    : "Nothing matches these filters."
                }
              />
            }
            columns={[
              {
                id: "item",
                header: "Item",
                cell: (item) => <ItemName name={item.name} colour={item.colour} sub={[item.partNumber, item.categoryName].filter(Boolean).join(" · ")} />,
              },
              {
                id: "machines",
                header: "Used by",
                hideBelow: "lg",
                cell: (item) =>
                  item.machineCount ? (
                    `${item.machineCount} machine${item.machineCount === 1 ? "" : "s"}`
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  ),
              },
              {
                id: "level",
                header: "Stock level",
                hideBelow: "md",
                cell: (item) => {
                  const v = view(item);
                  return <LevelBar onHand={v.onHand} levels={v.levels} status={v.status} className="max-w-40" />;
                },
              },
              {
                id: "onHand",
                header: "On hand",
                align: "end",
                cellClassName: "tabular-nums whitespace-nowrap",
                cell: (item) => {
                  const v = view(item);
                  return (
                    <span>
                      <span className="font-semibold">{quantityLabel(v.onHand, item.unit)}</span>
                      {v.onOrder ? <span className="block text-xs text-info">+{v.onOrder} coming</span> : null}
                    </span>
                  );
                },
              },
              {
                id: "status",
                header: "Status",
                card: "subtitle",
                cell: (item) => <StockStatusBadge status={view(item).status} vendorSupplied={item.vendorSupplied} />,
              },
              {
                id: "cover",
                header: "Lasts",
                hideBelow: "xl",
                cell: (item) => (item.vendorSupplied ? <span className="text-muted-foreground">—</span> : <CoverBadge days={item.coverDays} />),
              },
            ]}
          />
          {rows.length ? <LevelLegend /> : null}
        </div>

        <div className="space-y-4">
          <CalmCard title="Running out soon" meta={<span className="text-xs text-muted-foreground">at the last 90 days&apos; pace</span>}>
            {overview.runningOut.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing has been issued recently enough to judge.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {overview.runningOut.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                    <Link href={`/assets/consumables/${item.id}`} className="min-w-0 truncate hover:underline">
                      <ItemName name={item.name} colour={item.colour} />
                    </Link>
                    <CoverBadge days={item.coverDays} />
                  </li>
                ))}
              </ul>
            )}
          </CalmCard>
          <CalmCard title="Recent movements" action={{ label: "All", href: "/assets/consumables/movements" }}>
            <MovementList rows={overview.recent} compact />
          </CalmCard>
          {overview.openOrders ? (
            <CalmCard title="On order" action={{ label: "Reorder list", href: "/assets/consumables/reorder?tab=orders" }}>
              <p className="text-sm text-muted-foreground">
                {overview.openOrders} order{overview.openOrders === 1 ? "" : "s"} waiting for approval or delivery.
              </p>
            </CalmCard>
          ) : null}
        </div>
      </div>
    </PageShell>
  );
}

function GettingStarted({ canManage, hasCategories, hasStores }: { canManage: boolean; hasCategories: boolean; hasStores: boolean }) {
  return (
    <div className="mb-4 rounded-xl border border-dashed border-border-strong bg-card p-4 text-sm">
      <p className="font-medium text-heading">Get started with consumables</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
        <li className={hasCategories ? "line-through" : undefined}>Add categories (toner, paper, cleaning…).</li>
        <li className={hasStores ? "line-through" : undefined}>Choose the places that hold stock (Setup → Stores).</li>
        <li>Add items, link toners to printer models, then receive your first delivery.</li>
      </ol>
      {canManage ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {hasCategories ? null : <StarterCategoriesButton />}
          {hasStores ? null : (
            <Button variant="outline" nativeButton={false} render={<Link href="/assets/consumables/setup/stores" />}>
              Choose stores
            </Button>
          )}
          <Button variant="outline" nativeButton={false} render={<Link href="/assets/consumables/new" />}>
            Add an item
          </Button>
        </div>
      ) : null}
    </div>
  );
}
