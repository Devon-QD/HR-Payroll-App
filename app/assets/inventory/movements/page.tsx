import type { Metadata } from "next";
import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { movementDay } from "@/src/modules/inventory/components/inventory-ui";
import { InventoryFrame } from "@/src/modules/inventory/components/inventory-frame";
import { MovementButtons } from "@/src/modules/inventory/components/movement-buttons";
import { NO_ASSET_WHERE } from "@/src/modules/assets/authz/asset-scope";
import { requireStockPage } from "@/src/modules/inventory/data/inventory-access";
import { getMovementFilterOptions, listMovements, MOVEMENT_TYPE_FILTERS } from "@/src/modules/inventory/data/get-movements";

export const metadata: Metadata = { title: "Stock movements" };
export const dynamic = "force-dynamic";

type Search = Promise<{ type?: string; q?: string; from?: string; to?: string; item?: string; asset?: string; department?: string }>;

const inputClass = "h-9 rounded-md border border-input bg-card px-3 text-sm";

export default async function InventoryMovementsPage({ searchParams }: { searchParams: Search }) {
  const [access, params] = await Promise.all([requireStockPage(), searchParams]);
  const filters = { type: params.type, q: params.q, from: params.from, to: params.to, item: params.item, asset: params.asset, department: params.department };
  const within = access.within("inventory.view");
  const [{ rows, total }, filterOptions] = await Promise.all([listMovements(access.organizationId, filters, 200, within), getMovementFilterOptions(access.organizationId, params.asset, within ? (access.assets?.where("view") ?? NO_ASSET_WHERE) : {})]);
  const query = new URLSearchParams(Object.entries(filters).filter((e): e is [string, string] => Boolean(e[1])));
  const filtered = query.size > 0;

  return (
    <InventoryFrame
      access={access}
      current="movements"
      description="Every delivery, issue, move and return, newest first. Each one has its own note to print."
      actions={<MovementButtons access={access} />}
    >
      <form className="flex flex-wrap items-center gap-2" action="/assets/inventory/movements" role="search">
        {params.item ? <input type="hidden" name="item" value={params.item} /> : null}
        {params.asset ? <input type="hidden" name="asset" value={params.asset} /> : null}
        <input name="q" defaultValue={params.q ?? ""} placeholder="Search number, item, person, machine, supplier or reference" aria-label="Search movements" className={`${inputClass} min-w-64 flex-1 sm:max-w-sm`} />
        <select name="type" defaultValue={params.type ?? ""} aria-label="Kind of movement" className={inputClass}>
          <option value="">All kinds</option>
          {MOVEMENT_TYPE_FILTERS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        {filterOptions.departments.length > 0 ? (
          <select name="department" defaultValue={params.department ?? ""} aria-label="Department" className={inputClass}>
            <option value="">All departments</option>
            {filterOptions.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        ) : null}
        <label className="flex items-center gap-1 text-sm text-muted-foreground">
          From
          <input type="date" name="from" defaultValue={params.from ?? ""} className={inputClass} />
        </label>
        <label className="flex items-center gap-1 text-sm text-muted-foreground">
          to
          <input type="date" name="to" defaultValue={params.to ?? ""} className={inputClass} />
        </label>
        <Button type="submit" variant="outline">
          Show
        </Button>
        {filtered ? (
          <Button variant="ghost" nativeButton={false} render={<Link href="/assets/inventory/movements" />}>
            Clear
          </Button>
        ) : null}
        {access.can("inventory.export") ? (
          <Button
            variant="outline"
            className="ml-auto"
            nativeButton={false}
            render={<Link href={`/assets/inventory/movements/export?${new URLSearchParams([...query, ["format", "xlsx"]]).toString()}`} />}
          >
            <Download data-icon="inline-start" />
            Download Excel
          </Button>
        ) : null}
      </form>
      {filterOptions.assetLabel ? (
        <p className="text-sm text-muted-foreground" data-testid="movements-for-asset">
          Showing movements for <span className="font-medium text-foreground">{filterOptions.assetLabel}</span>.{" "}
          <Link href={`/assets/${params.asset}`} className="text-primary underline-offset-2 hover:underline">
            Open the asset
          </Link>
        </p>
      ) : null}

      <DataTable
        caption="Stock movements"
        rows={rows}
        getRowId={(row) => row.id}
        rowHref={(row) => `/assets/inventory/movements/${row.id}`}
        rowLabel={(row) => `Open ${row.number}`}
        empty={<EmptyState variant="dashed" description={filtered ? "Nothing matches. Change the search or filters." : "No movements yet. Receive or issue stock to start."} />}
        columns={[
          {
            id: "number",
            header: "Movement",
            cell: (row) => (
              <span className="flex flex-col">
                <span className="font-medium text-foreground">
                  {row.label}
                  {row.reversed ? <span className="ml-1 text-xs font-normal text-muted-foreground">(reversed)</span> : null}
                </span>
                <span className="text-xs text-muted-foreground">
                  {row.number} · {movementDay(row.occurredAt)}
                </span>
              </span>
            ),
          },
          { id: "items", header: "Items", cell: (row) => <span className="line-clamp-2">{row.summary}</span> },
          { id: "where", header: "Where", hideBelow: "lg", cell: (row) => row.where ?? "—" },
          { id: "party", header: "Supplier or for", hideBelow: "md", cell: (row) => row.party ?? "—" },
          { id: "by", header: "Recorded by", hideBelow: "xl", cell: (row) => row.by || "—" },
        ]}
      />
      {total > rows.length ? (
        <p className="text-xs text-muted-foreground">
          Showing the newest {rows.length} of {total}. Narrow the dates or search{access.can("inventory.export") ? ", or download them all to Excel" : ""}.
        </p>
      ) : null}
    </InventoryFrame>
  );
}
