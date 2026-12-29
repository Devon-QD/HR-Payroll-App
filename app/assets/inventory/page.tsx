import type { Metadata } from "next";
import { AlertTriangle, Archive, Boxes, PackagePlus, PackageX, Pencil, ScanBarcode, TrendingDown, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { PhoneFilters } from "@/src/components/layout/phone-filters";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { DataTable, type DataTableColumn } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { CalmCard } from "@/src/components/record/detail";
import { ActivityTimeline, PanelActions, PanelCallout, PanelFigure, PanelPhoto, PanelSection, SELECTED_ROW_CLASS } from "@/src/components/record/panel-parts";
import { AssetCountFilters } from "@/src/modules/assets/components/asset-count-filters";
import { AssetRegisterWorkspace } from "@/src/modules/assets/components/asset-register-workspace";
import { InventoryFrame } from "@/src/modules/inventory/components/inventory-frame";
import { ItemThumb, LevelBar, LevelLegend, movementDay, StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import { MovementButtons } from "@/src/modules/inventory/components/movement-buttons";
import { IssueShortcut } from "@/src/modules/inventory/components/issue-shortcut";
import { StarterSetupButton } from "@/src/modules/inventory/components/settings-forms";
import { requireStockPage, type InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { getItemDetail, getRegister, listUnits, type RegisterRow } from "@/src/modules/inventory/data/get-inventory";
import { quantityLabel, type StockStatus } from "@/src/modules/inventory/lib/levels";
import { onOrderText } from "@/src/modules/inventory/lib/on-order";
import { OnOrderNote } from "@/src/modules/inventory/components/on-order-note";
import { OrderWhy } from "@/src/modules/inventory/components/order-why";

export const metadata: Metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

type Search = Promise<{ q?: string; category?: string; location?: string; status?: string; archived?: string; item?: string }>;

export default async function InventoryStockPage({ searchParams }: { searchParams: Search }) {
  const [access, params] = await Promise.all([requireStockPage(), searchParams]);
  const archived = params.archived === "1";
  const status = ["attention", "low", "out"].includes(params.status ?? "") ? params.status : undefined;
  const within = access.within("inventory.view");
  const [register, units, picked] = await Promise.all([
    getRegister(access.organizationId, { q: params.q, category: params.category, location: params.location, status, archived }, within),
    listUnits(access.organizationId),
    params.item ? getItemDetail(access.organizationId, params.item, within) : Promise.resolve(null),
  ]);
  const { rows, counts, categories, locations } = register;
  const canAdd = access.can("inventory.items.manage");

  const href = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged: Record<string, string | undefined> = { q: params.q, category: params.category, location: params.location, status, archived: archived ? "1" : undefined, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const s = next.toString();
    return s ? `/assets/inventory?${s}` : "/assets/inventory";
  };
  const locationName = new Map(locations.map((l) => [l.locationId, l.path]));
  const filtered = Boolean(params.q || params.category || params.location || status);
  // With an item open beside the list, its place shows in the panel instead.
  const whereColumn: DataTableColumn<RegisterRow> = {
    id: "where",
    header: "Where",
    card: "hidden",
    hideBelow: "xl",
    cell: (row) =>
      row.locations.length === 0 ? (
        <span className="text-muted-foreground">—</span>
      ) : row.locations.length === 1 ? (
        <span className="truncate">{locationName.get(row.locations[0].locationId) ?? "Elsewhere"}</span>
      ) : (
        `${row.locations.length} places`
      ),
  };

  const canQuick = access.can("inventory.issue") || access.can("inventory.receive");
  // The two everyday actions keep their buttons on a phone; the rest go in a menu.
  const phoneMenu = [
    ...(canQuick ? [{ key: "quick", label: "Quick issue and receive", href: "/assets/inventory/quick" }] : []),
    ...(access.can("inventory.receive") ? [{ key: "receive", label: "Receive a delivery", href: "/assets/inventory/receive" }] : []),
    ...(canAdd ? [{ key: "add", label: "New item, with every detail", href: "/assets/inventory/items/new" }, { key: "list", label: "Add a list, or paste from Excel", href: "/assets/inventory/items/list" }] : []),
  ];

  return (
    <InventoryFrame
      access={access}
      current="stock"
      description="Everything you keep in stock, how much is on hand and where, and what is running low."
      actions={
        <>
          {canQuick ? (
            <Button variant="outline" className="max-md:hidden" nativeButton={false} render={<Link href="/assets/inventory/quick" />} data-testid="stock-quick-link">
              <ScanBarcode data-icon="inline-start" />
              Quick <kbd className="ml-1 rounded border px-1 font-mono text-[0.6875rem] text-muted-foreground">Q</kbd>
            </Button>
          ) : null}
          <MovementButtons access={access} kinds={["issue"]} />
          {canAdd || access.can("inventory.receive") ? (
            <Button variant="outline" nativeButton={false} render={<Link href="/assets/add" />}>
              <PackagePlus data-icon="inline-start" />
              Add
            </Button>
          ) : null}
          {canAdd || access.can("inventory.receive") ? (
            <span className="max-md:hidden">
              <OverflowMenu label="More ways to add items" items={phoneMenu.filter((entry) => entry.key !== "quick")} />
            </span>
          ) : null}
          <span className="md:hidden">
            <OverflowMenu label="More stock actions" items={phoneMenu} />
          </span>
          <IssueShortcut enabled={access.can("inventory.issue")} />
        </>
      }
    >
      <GettingStarted access={access} hasCategories={categories.length > 0} hasUnits={units.length > 0} hasLocations={locations.length > 0} hasItems={counts.all > 0 || archived} />

      <AssetCountFilters
        variant="strip"
        ariaLabel="Filter stock"
        items={[
          { key: "all", label: archived ? "Archived items" : "Items", count: counts.all, href: href({ status: undefined }), active: !status, icon: archived ? Archive : Boxes, tone: "default" },
          { key: "attention", label: "Need attention", count: counts.attention, href: href({ status: "attention" }), active: status === "attention", icon: AlertTriangle, tone: "warning", attention: true },
          { key: "low", label: "Getting low", count: counts.low, href: href({ status: "low" }), active: status === "low", icon: TrendingDown, tone: "info", attention: true },
          { key: "out", label: "Out of stock", count: counts.out, href: href({ status: "out" }), active: status === "out", icon: PackageX, tone: "danger", attention: true },
        ]}
      />

      <form className="flex flex-wrap items-center gap-2" action="/assets/inventory" role="search">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        {archived ? <input type="hidden" name="archived" value="1" /> : null}
        <input
          name="q"
          defaultValue={params.q ?? ""}
          placeholder="Search name, code, barcode, brand or model"
          aria-label="Search stock"
          className="h-10 min-w-0 flex-1 rounded-md md:h-9 md:min-w-64 border border-input bg-card px-3 text-sm sm:max-w-sm"
        />
        <PhoneFilters active={[params.category, params.location].filter(Boolean).length}>
          <select name="category" defaultValue={params.category ?? ""} aria-label="Category" className="h-9 rounded-md border border-input bg-card px-3 text-sm">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {"  ".repeat(c.depth)}
                {c.name}
              </option>
            ))}
          </select>
          {locations.length > 1 ? (
            <select name="location" defaultValue={params.location ?? ""} aria-label="Location" className="h-9 rounded-md border border-input bg-card px-3 text-sm">
              <option value="">All locations</option>
              {locations.map((l) => (
                <option key={l.locationId} value={l.locationId}>
                  {l.path}
                </option>
              ))}
            </select>
          ) : null}
          <Button type="submit" variant="outline">
            Show
          </Button>
          {filtered ? (
            <Button variant="ghost" nativeButton={false} render={<Link href={archived ? "/assets/inventory?archived=1" : "/assets/inventory"} />}>
              Clear
            </Button>
          ) : null}
          <Link href={archived ? "/assets/inventory" : "/assets/inventory?archived=1"} className="ml-auto text-sm text-muted-foreground hover:text-foreground hover:underline">
            {archived ? "Back to items in use" : "Archived items"}
          </Link>
        </PhoneFilters>
      </form>

      <AssetRegisterWorkspace
        main={
          <div className="space-y-2">
            <DataTable
              caption="Stock"
              cardLayout="list"
              rows={rows}
              getRowId={(row) => row.id}
              rowHref={(row) => href({ item: row.id })}
              rowLabel={(row) => `Show ${row.name}`}
              rowClassName={(row) => (row.id === params.item ? SELECTED_ROW_CLASS : undefined)}
              minWidthClassName={picked ? "md:min-w-0" : undefined}
              empty={
                <EmptyState
                  variant="dashed"
                  description={counts.all === 0 ? (archived ? "No archived items." : canAdd ? "No items yet. Add the first with Add item." : "No items have been added yet.") : "Nothing matches. Change the search or filters."}
                  action={
                    counts.all === 0 && !archived && canAdd ? (
                      <Button nativeButton={false} render={<Link href="/assets/inventory/items/new" />}>
                        <PackagePlus data-icon="inline-start" />
                        Add item
                      </Button>
                    ) : undefined
                  }
                />
              }
              columns={[
                {
                  id: "item",
                  header: "Item",
                  cell: (row) => (
                    <span className="flex min-w-0 items-center gap-2.5">
                      <ItemThumb itemId={row.id} photoFileId={row.photoFileId} name={row.name} />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-medium text-foreground">{row.name}</span>
                        <span className="hidden truncate text-xs text-muted-foreground md:inline">{[row.sku, row.categoryPath].filter(Boolean).join(" · ")}</span>
                        <span className="mt-0.5 text-xs font-normal text-muted-foreground md:hidden">
                          {row.available > 0 ? `${quantityLabel(row.available, row.unit)} left` : "None left"}
                          {row.levels?.reorderAt != null ? ` · reorder at ${row.levels.reorderAt.toLocaleString("en-TT")}` : ""}
                          {row.onOrder ? ` · ${onOrderText(row.onOrder, row.unit)}` : ""}
                        </span>
                        <LevelBar available={row.available} levels={row.levels} status={row.stock} className="mt-2 max-w-40 md:hidden" />
                      </span>
                    </span>
                  ),
                },
                ...(picked ? [] : [whereColumn]),
                {
                  id: "available",
                  header: "Available",
                  card: "hidden",
                  cellClassName: "tabular-nums",
                  cell: (row) => (
                    <span className="flex min-w-28 flex-col gap-1.5">
                      <span className="whitespace-nowrap">
                        <span className="font-semibold text-foreground">{quantityLabel(row.available, row.unit)}</span>
                        {row.reserved ? <span className="text-xs text-muted-foreground"> · {row.reserved} reserved</span> : null}
                      </span>
                      <LevelBar available={row.available} levels={row.levels} status={row.stock} className="max-w-40" />
                      {row.onOrder ? <span className="text-xs text-muted-foreground">{onOrderText(row.onOrder, row.unit)}</span> : null}
                    </span>
                  ),
                },
                {
                  id: "reorder",
                  header: "Reorder at",
                  card: "hidden",
                  align: "end",
                  hideBelow: "md",
                  cellClassName: "tabular-nums",
                  cell: (row) => (row.levels?.reorderAt !== null && row.levels?.reorderAt !== undefined ? row.levels.reorderAt.toLocaleString("en-TT") : <span className="text-muted-foreground">—</span>),
                },
                {
                  id: "status",
                  header: "Status",
                  card: "badges",
                  cell: (row) => <StockStatusBadge status={row.stock} />,
                },
              ]}
            />
            {rows.length ? <LevelLegend /> : null}
          </div>
        }
        preview={picked ? <Inspection detail={picked} closeHref={href({ item: undefined })} access={access} /> : null}
      />
    </InventoryFrame>
  );
}

function Inspection({ detail, closeHref, access }: { detail: NonNullable<Awaited<ReturnType<typeof getItemDetail>>>; closeHref: string; access: InventoryAccess }) {
  const { item, levels } = detail;
  const unit = { name: item.baseUnit.name, plural: item.baseUnit.plural };
  const active = item.status === "ACTIVE";
  const canEdit = access.can("inventory.items.manage") && active;
  return (
    <CalmCard
      title={
        <span className="min-w-0">
          <span className="block truncate text-lg">{item.name}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground">{[item.sku, item.categoryPath].join(" · ")}</span>
        </span>
      }
      meta={
        <span className="flex items-center gap-1.5">
          <StockStatusBadge status={detail.status} />
          <Link href={closeHref} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="size-4" />
          </Link>
        </span>
      }
    >
      <div className="space-y-4" data-testid="inventory-inspection">
        {item.photoFileId ? <PanelPhoto src={`/assets/inventory/items/${item.id}/files/${item.photoFileId}`} alt={`Photo of ${item.name}`} /> : null}

        <div className="space-y-2">
          <PanelFigure value={detail.available.toLocaleString("en-TT", { maximumFractionDigits: 3 })} label={`${(detail.available === 1 ? unit.name : (unit.plural ?? unit.name)).toLowerCase()} available`} />
          <LevelBar available={detail.available} levels={levels} status={detail.status} className="h-2.5" />
          <p className="flex justify-between gap-2 text-xs text-muted-foreground">
            <span>{levels?.reorderAt !== null && levels?.reorderAt !== undefined ? `Reorder at ${levels.reorderAt}` : levels ? "No reorder point" : "No levels set"}</span>
            {levels?.maxLevel !== null && levels?.maxLevel !== undefined ? <span>Max {levels.maxLevel}</span> : null}
          </p>
          {detail.reserved ? <p className="text-xs text-muted-foreground">{quantityLabel(detail.onHand, unit)} on hand, {detail.reserved} reserved for requests.</p> : null}
        </div>

        <LevelCallout available={detail.available} status={detail.status} reorderAt={levels?.reorderAt ?? null} suggested={detail.suggested} unit={unit} />
        <OnOrderNote onOrder={detail.onOrder} unit={unit} />
        <OrderWhy advice={detail.advice} />

        <PanelSection title={detail.stock.length > 1 ? "Storage locations" : "Storage location"}>
          {detail.stock.length === 0 ? (
            <p className="text-sm text-muted-foreground">None in stock.</p>
          ) : detail.stock.length === 1 ? (
            <p className="text-sm font-medium">{detail.stock[0].path}</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {detail.stock.map((s) => (
                <li key={s.locationId} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate" title={s.path}>
                    {s.path}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">{s.onHand}</span>
                </li>
              ))}
            </ul>
          )}
        </PanelSection>

        <PanelSection title="Recent movement">
          <ActivityTimeline
            empty="No movements yet."
            entries={detail.movements.slice(0, 4).map((m) => ({
              id: m.id,
              href: `/assets/inventory/movements/${m.transactionId}`,
              title: (
                <>
                  {m.label} {m.quantity.toLocaleString("en-TT", { maximumFractionDigits: 3 })}
                  {m.toWhom ? <span className="font-normal text-muted-foreground"> · {m.toWhom}</span> : null}
                </>
              ),
              meta: `${movementDay(m.occurredAt)} · ${m.number}`,
              tone: m.sign > 0 ? "in" : m.sign < 0 ? "out" : "neutral",
            }))}
          />
          {detail.movements.length > 4 ? (
            <Link href={`/assets/inventory/movements?item=${item.id}`} className="mt-2 inline-block text-xs text-primary hover:underline">
              All movements
            </Link>
          ) : null}
        </PanelSection>

        <PanelActions>
          {active ? <MovementButtons access={access} itemId={item.id} categoryId={item.categoryId} kinds={["issue", "receive"]} /> : null}
          <Button variant="outline" nativeButton={false} render={<Link href={`/assets/inventory/items/${item.id}`} />}>
            Open item
          </Button>
          {canEdit ? (
            <Button variant="ghost" size="icon" aria-label={`Edit ${item.name}`} nativeButton={false} render={<Link href={`/assets/inventory/items/${item.id}/edit`} />} className="!flex-none">
              <Pencil />
            </Button>
          ) : null}
        </PanelActions>
      </div>
    </CalmCard>
  );
}

/** Says why stock needs attention, and how much to order. */
function LevelCallout({ available, status, reorderAt, suggested, unit }: { available: number; status: StockStatus; reorderAt: number | null; suggested: number | null; unit: { name: string; plural: string | null } }) {
  const order = suggested ? ` · order about ${quantityLabel(suggested, unit)}` : "";
  if (status === "out") return <PanelCallout tone="danger">Out of stock{order}</PanelCallout>;
  if ((status === "critical" || status === "reorder") && reorderAt !== null) {
    const below = reorderAt - available;
    return (
      <PanelCallout tone={status === "critical" ? "danger" : "warning"}>
        {below > 0 ? `${below.toLocaleString("en-TT", { maximumFractionDigits: 3 })} below the reorder point` : "At the reorder point"}
        {order}
      </PanelCallout>
    );
  }
  // No reorder point typed: its use says it is running out.
  if (status === "reorder") return <PanelCallout tone="warning">Running low for how fast it is used{order}</PanelCallout>;
  if (status === "early") return <PanelCallout tone="info">Getting low; reorder soon.</PanelCallout>;
  if (status === "over") return <PanelCallout tone="info">More than the maximum is in stock.</PanelCallout>;
  return null;
}

function GettingStarted({ access, hasCategories, hasUnits, hasLocations, hasItems }: { access: InventoryAccess; hasCategories: boolean; hasUnits: boolean; hasLocations: boolean; hasItems: boolean }) {
  if (hasItems && hasLocations) return null;
  const canSet = access.can("inventory.items.manage");
  const steps = [
    { done: hasCategories && hasUnits, text: "Categories and units: what you keep and what it is counted in.", href: "/assets/inventory/settings", show: canSet },
    { done: hasLocations, text: "The store rooms, shelves and bins that hold stock.", href: "/assets/inventory/settings/stock-locations", show: access.can("inventory.settings") },
    { done: hasItems, text: "Your items, with the stock already on the shelf.", href: "/assets/inventory/items/new", show: canSet },
  ];
  if (!steps.some((s) => s.show)) return null;
  return (
    <div className="rounded-xl border border-dashed border-border-strong bg-card p-4 text-sm" data-testid="inventory-getting-started">
      <p className="font-medium text-heading">Set up inventory in three steps</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
        {steps.map((s) => (
          <li key={s.href} className={s.done ? "line-through" : undefined}>
            {s.show && !s.done ? (
              <Link href={s.href} className="text-primary hover:underline">
                {s.text}
              </Link>
            ) : (
              s.text
            )}
          </li>
        ))}
      </ol>
      {canSet && !(hasCategories && hasUnits) ? (
        <div className="mt-3">
          <StarterSetupButton />
        </div>
      ) : null}
    </div>
  );
}

