import type { Metadata } from "next";
import { History } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { ColourDot, formatMoney } from "@/src/modules/consumables/components/consumables-ui";
import { MovementIcon, movementSentence } from "@/src/modules/consumables/components/movement-list";
import { consumablesNavAccess, requireConsumablesView } from "@/src/modules/consumables/data/consumables-access";
import { listMovements } from "@/src/modules/consumables/data/get-consumables";
import { loadItemFacts } from "@/src/modules/consumables/data/stock-facts";
import { isMovementKind, MOVEMENT_KINDS, MOVEMENT_LABELS } from "@/src/modules/consumables/lib/consumable-rules";

export const metadata: Metadata = { title: "Consumables movements" };
export const dynamic = "force-dynamic";

type Search = Promise<{ item?: string; store?: string; kind?: string; machine?: string; from?: string; to?: string }>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default async function MovementsPage({ searchParams }: { searchParams: Search }) {
  const [access, params] = await Promise.all([requireConsumablesView(), searchParams]);
  const filters = {
    itemId: params.item || undefined,
    locationId: params.store || undefined,
    kind: params.kind && isMovementKind(params.kind) ? params.kind : undefined,
    assetId: params.machine || undefined,
    from: params.from && DATE.test(params.from) ? params.from : undefined,
    to: params.to && DATE.test(params.to) ? params.to : undefined,
  };
  const [rows, { items, stores }] = await Promise.all([
    listMovements(access.organizationId, filters),
    loadItemFacts(access.organizationId, { includeInactive: true }),
  ]);
  const filtered = Object.values(filters).some(Boolean);
  const exportQuery = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Consumables movements"
        description="Every issue, delivery, correction and move, newest first. Stock on the shelf is the sum of these."
        icon={History}
        actions={
          <ReportDownloadButton href={`/assets/consumables/movements/export?${exportQuery ? `${exportQuery}&` : ""}format=xlsx`} />
        }
      />
      <AssetSectionTabs access={consumablesNavAccess(access)} current="consumables" />

      <form action="/assets/consumables/movements" className="mt-2 flex flex-wrap items-end gap-2 text-sm">
        <select name="item" defaultValue={filters.itemId ?? ""} aria-label="Item" className="h-9 max-w-64 rounded-md border border-input bg-card px-3">
          <option value="">All items</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
        <select name="kind" defaultValue={filters.kind ?? ""} aria-label="Kind" className="h-9 rounded-md border border-input bg-card px-3">
          <option value="">All kinds</option>
          {MOVEMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {MOVEMENT_LABELS[k]}
            </option>
          ))}
        </select>
        {stores.length > 1 ? (
          <select name="store" defaultValue={filters.locationId ?? ""} aria-label="Store" className="h-9 rounded-md border border-input bg-card px-3">
            <option value="">All stores</option>
            {stores.map((s) => (
              <option key={s.locationId} value={s.locationId}>
                {s.name}
              </option>
            ))}
          </select>
        ) : null}
        {filters.assetId ? <input type="hidden" name="machine" value={filters.assetId} /> : null}
        <label className="flex items-center gap-1.5">
          From <input type="date" name="from" defaultValue={filters.from} className="h-9 rounded-md border border-input bg-card px-2" />
        </label>
        <label className="flex items-center gap-1.5">
          to <input type="date" name="to" defaultValue={filters.to} className="h-9 rounded-md border border-input bg-card px-2" />
        </label>
        <Button type="submit" variant="outline">
          Show
        </Button>
        {filtered ? (
          <Button variant="ghost" nativeButton={false} render={<Link href="/assets/consumables/movements" />}>
            Clear
          </Button>
        ) : null}
      </form>

      <div className="mt-4">
        <DataTable
          caption="Movements"
          rows={rows}
          getRowId={(r) => r.id}
          empty={<EmptyState variant="dashed" description={filtered ? "No movements match these filters." : "Nothing has been received or issued yet."} />}
          columns={[
            { id: "kind", header: "", cell: (r) => <MovementIcon kind={r.kind} />, card: "hidden" },
            {
              id: "what",
              header: "What happened",
              card: "title",
              cell: (r) => (
                <div className="min-w-0">
                  <Link href={`/assets/consumables/${r.itemId}`} className="flex items-center gap-1.5 font-medium hover:underline">
                    <ColourDot colour={r.colour} />
                    {movementSentence({ ...r, counterpart: null })}
                  </Link>
                  {r.note ? <p className="text-xs text-muted-foreground">“{r.note}”</p> : null}
                </div>
              ),
            },
            {
              id: "to",
              header: "To or from",
              cell: (r) =>
                r.counterpartHref ? (
                  <Link href={r.counterpartHref} className="hover:underline">
                    {r.counterpart}
                  </Link>
                ) : (
                  (r.counterpart ?? <span className="text-muted-foreground">—</span>)
                ),
            },
            { id: "dept", header: "Department", hideBelow: "xl", cell: (r) => r.departmentName ?? <span className="text-muted-foreground">—</span> },
            { id: "store", header: "Store", hideBelow: "lg", cell: (r) => r.storeName },
            {
              id: "ref",
              header: "Reference",
              hideBelow: "xl",
              cell: (r) =>
                r.orderHref ? (
                  <Link href={r.orderHref} className="hover:underline">
                    {r.orderNumber}
                  </Link>
                ) : r.ticketId ? (
                  <Link href={`/messages/r/${r.ticketId}`} className="hover:underline">
                    Help desk request
                  </Link>
                ) : (
                  (r.reference ?? (r.meterReading !== null ? `Page count ${r.meterReading.toLocaleString()}` : <span className="text-muted-foreground">—</span>))
                ),
            },
            {
              id: "value",
              header: "Value",
              align: "end",
              hideBelow: "md",
              cellClassName: "tabular-nums",
              cell: (r) => (r.unitCost === null ? <span className="text-muted-foreground">—</span> : formatMoney(Math.abs(r.quantity) * r.unitCost)),
            },
            {
              id: "when",
              header: "When",
              nowrap: true,
              card: "subtitle",
              cell: (r) => (
                <span>
                  {formatDisplayDate(r.occurredAt)}
                  {r.byName ? <span className="block text-xs text-muted-foreground">{r.byName}</span> : null}
                </span>
              ),
            },
            ...(access.canManage
              ? [
                  {
                    id: "remove",
                    header: "",
                    interactive: true,
                    card: "hidden" as const,
                    cell: (r: (typeof rows)[number]) => <RemoveRecordButton kind="consumableMovement" id={r.id} name={`this ${r.kind.toLowerCase().replace("_", " ")}`} iconOnly size="xs" />,
                  },
                ]
              : []),
          ]}
        />
        {rows.length === 500 ? <p className="mt-2 text-xs text-muted-foreground">Showing the latest 500. Narrow the dates to see older ones, or download Excel.</p> : null}
      </div>
    </PageShell>
  );
}
