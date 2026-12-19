import type { Metadata } from "next";
import { AlertTriangle, Archive, Boxes, PackagePlus, PackageX, TrendingDown, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { CalmCard } from "@/src/components/record/detail";
import { AssetCountFilters } from "@/src/modules/assets/components/asset-count-filters";
import { AssetRegisterWorkspace } from "@/src/modules/assets/components/asset-register-workspace";
import { InventoryFrame } from "@/src/modules/inventory/components/inventory-frame";
import { ItemThumb, LevelBar, LevelLegend, StockStatusBadge } from "@/src/modules/inventory/components/inventory-ui";
import { MovementList } from "@/src/modules/inventory/components/movement-list";
import { MovementButtons } from "@/src/modules/inventory/components/movement-buttons";
import { IssueShortcut } from "@/src/modules/inventory/components/issue-shortcut";
import { StarterSetupButton } from "@/src/modules/inventory/components/settings-forms";
import { requireInventoryPage, type InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { getItemDetail, getRegister, listUnits } from "@/src/modules/inventory/data/get-inventory";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";

export const metadata: Metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

type Search = Promise<{ q?: string; category?: string; location?: string; status?: string; archived?: string; item?: string }>;

export default async function InventoryStockPage({ searchParams }: { searchParams: Search }) {
  const [access, params] = await Promise.all([requireInventoryPage(), searchParams]);
  const archived = params.archived === "1";
  const status = ["attention", "low", "out"].includes(params.status ?? "") ? params.status : undefined;
  const [register, units, picked] = await Promise.all([
    getRegister(access.organizationId, { q: params.q, category: params.category, location: params.location, status, archived }),
    listUnits(access.organizationId),
    params.item ? getItemDetail(access.organizationId, params.item) : Promise.resolve(null),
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

  return (
    <InventoryFrame
      access={access}
      current="stock"
      description="Everything you keep in stock, how much is on hand and where, and what is running low."
      actions={
        <>
          <MovementButtons access={access} kinds={["issue", "receive"]} />
          {canAdd ? (
            <Button variant="outline" nativeButton={false} render={<Link href="/assets/inventory/items/new" />}>
              <PackagePlus data-icon="inline-start" />
              Add item
            </Button>
          ) : null}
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
          className="h-9 min-w-64 flex-1 rounded-md border border-input bg-card px-3 text-sm sm:max-w-sm"
        />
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
      </form>

      <AssetRegisterWorkspace
        main={
          <div className="space-y-2">
            <DataTable
              caption="Stock"
              rows={rows}
              getRowId={(row) => row.id}
              rowHref={(row) => href({ item: row.id })}
              rowLabel={(row) => `Show ${row.name}`}
              rowClassName={(row) => (row.id === params.item ? "bg-tint" : undefined)}
              empty={
                <EmptyState
                  variant="dashed"
                  description={counts.all === 0 ? (archived ? "No archived items." : canAdd ? "No items yet. Add the first one." : "No items have been added yet.") : "Nothing matches. Change the search or filters."}
                />
              }
              columns={[
                {
                  id: "item",
                  header: "Item",
                  cell: (row) => (
                    <span className="flex min-w-0 items-center gap-2.5">
                      <ItemThumb itemId={row.id} photoFileId={row.photoFileId} name={row.name} size="sm" />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-medium text-foreground">{row.name}</span>
                        <span className="truncate text-xs text-muted-foreground">{[row.sku, row.categoryPath].filter(Boolean).join(" · ")}</span>
                      </span>
                    </span>
                  ),
                },
                {
                  id: "where",
                  header: "Where",
                  hideBelow: "xl",
                  cell: (row) =>
                    row.locations.length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : row.locations.length === 1 ? (
                      <span className="truncate">{locationName.get(row.locations[0].locationId) ?? "Elsewhere"}</span>
                    ) : (
                      `${row.locations.length} places`
                    ),
                },
                {
                  id: "level",
                  header: "Level",
                  hideBelow: "md",
                  cell: (row) => <LevelBar available={row.available} levels={row.levels} status={row.stock} className="max-w-36" />,
                },
                {
                  id: "available",
                  header: "Available",
                  align: "end",
                  cellClassName: "tabular-nums whitespace-nowrap",
                  cell: (row) => (
                    <span>
                      <span className="font-semibold">{quantityLabel(row.available, row.unit)}</span>
                      {row.reserved ? <span className="block text-xs text-muted-foreground">{row.reserved} reserved</span> : null}
                    </span>
                  ),
                },
                {
                  id: "status",
                  header: "Status",
                  card: "subtitle",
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
  const { item } = detail;
  const unit = { name: item.baseUnit.name, plural: item.baseUnit.plural };
  return (
    <CalmCard
      title={
        <span className="flex min-w-0 items-center gap-2.5">
          <ItemThumb itemId={item.id} photoFileId={item.photoFileId} name={item.name} />
          <span className="min-w-0">
            <span className="block truncate">{item.name}</span>
            <span className="block truncate text-xs font-normal text-muted-foreground">{[item.sku, item.categoryPath].join(" · ")}</span>
          </span>
        </span>
      }
      meta={
        <Link href={closeHref} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-4" />
        </Link>
      }
    >
      <div className="space-y-4" data-testid="inventory-inspection">
        <div className="flex items-center justify-between gap-2">
          <p className="text-2xl font-semibold tabular-nums">{quantityLabel(detail.available, unit)}</p>
          <StockStatusBadge status={detail.status} />
        </div>
        <LevelBar available={detail.available} levels={detail.levels} status={detail.status} />
        {detail.levels ? (
          <p className="text-xs text-muted-foreground">
            {[
              detail.levels.earlyWarnAt !== null ? `Early warning ${detail.levels.earlyWarnAt}` : null,
              detail.levels.reorderAt !== null ? `reorder at ${detail.levels.reorderAt}` : null,
              detail.levels.criticalAt !== null ? `critical ${detail.levels.criticalAt}` : null,
              detail.levels.maxLevel !== null ? `max ${detail.levels.maxLevel}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">No levels set.</p>
        )}
        {detail.suggested ? <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-ink">Reorder about {quantityLabel(detail.suggested, unit)}.</p> : null}

        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">By location</p>
          {detail.stock.length === 0 ? (
            <p className="text-sm text-muted-foreground">None in stock.</p>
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
        </div>

        <div>
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Recent</p>
          <MovementList rows={detail.movements.slice(0, 5)} unit={unit} compact showCost={false} />
        </div>

        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
          {item.status === "ACTIVE" ? <MovementButtons access={access} itemId={item.id} kinds={["issue", "receive", "transfer"]} size="sm" /> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/assets/inventory/items/${item.id}`} />}>
            Open item
          </Button>
          {access.can("inventory.items.manage") && item.status === "ACTIVE" ? (
            <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/assets/inventory/items/${item.id}/edit`} />}>
              Edit
            </Button>
          ) : null}
        </div>
      </div>
    </CalmCard>
  );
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

