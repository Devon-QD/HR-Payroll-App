import type { Metadata } from "next";
import { notFound } from "next/navigation";

import Link from "@/src/components/app/link";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ColourDot, formatMoney, StockStatusBadge } from "@/src/modules/consumables/components/consumables-ui";
import { getStockReport } from "@/src/modules/consumables/data/get-stock-report";
import type { StockStatus } from "@/src/modules/consumables/lib/consumable-rules";
import { ReportLayout, ReportSummaryGrid } from "@/src/modules/reports/components/report-layout";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = { title: "Consumables on hand" };
export const dynamic = "force-dynamic";

const pill = "rounded-full border px-3 py-1";

export default async function SuppliesStockReportPage({ searchParams }: { searchParams: Promise<{ store?: string }> }) {
  await requireReportAccess(findReportDefinition("supplies-stock")!);
  const [params, organizationId] = await Promise.all([searchParams, getSessionOrganizationId()]);
  if (!organizationId) notFound();
  const data = await getStockReport(organizationId, params.store ?? null);
  const exportHref = data.store
    ? `/reports/assets/consumables-stock/export?store=${data.store.locationId}&format=xlsx`
    : "/reports/assets/consumables-stock/export?format=xlsx";
  const storeLinks = [{ locationId: "", name: "All stores" }, ...data.stores];
  return (
    <ReportLayout
      title="Consumables on hand"
      description="What is on the shelf in each store and what it is worth at the average price paid."
      actions={<ReportDownloadButton href={exportHref} />}
      filters={
        data.stores.length > 1 ? (
          <nav aria-label="Stores" className="flex flex-wrap gap-1 text-sm">
            {storeLinks.map((s) => {
              const current = (data.store?.locationId ?? "") === s.locationId;
              return (
                <Link
                  key={s.locationId || "all"}
                  href={s.locationId ? `/reports/assets/consumables-stock?store=${s.locationId}` : "/reports/assets/consumables-stock"}
                  aria-current={current ? "page" : undefined}
                  className={current ? `${pill} border-primary bg-tint font-medium text-primary` : `${pill} border-border text-muted-foreground hover:bg-muted`}
                >
                  {s.name}
                </Link>
              );
            })}
          </nav>
        ) : null
      }
    >
      <ReportSummaryGrid
        items={[
          { label: "Value on the shelf", value: formatMoney(data.totals.value) },
          { label: "Items on the shelf", value: data.totals.units },
          { label: "Low", value: data.totals.low },
          { label: "Out", value: data.totals.out },
        ]}
      />
      <DataTable
        caption="Consumables on hand"
        rows={data.rows}
        getRowId={(r) => r.key}
        rowHref={(r) => `/assets/consumables/${r.itemId}`}
        empty={<EmptyState variant="dashed" description="No stock recorded yet." />}
        columns={[
          {
            id: "name",
            header: "Item",
            card: "title",
            cell: (r) => (
              <span className="flex items-center gap-1.5 font-medium">
                <ColourDot colour={r.colour} />
                {r.name}
              </span>
            ),
          },
          { id: "category", header: "Category", hideBelow: "lg", cell: (r) => r.category },
          { id: "store", header: "Store", cell: (r) => (r.shelf ? `${r.store} · ${r.shelf}` : r.store) },
          { id: "onHand", header: "On hand", align: "end", cellClassName: "tabular-nums", cell: (r) => r.onHand },
          {
            id: "levels",
            header: "Low / reorder / max",
            hideBelow: "md",
            cell: (r) => (r.low === null ? "—" : `${r.low} / ${r.reorderPoint} / ${r.max || "—"}`),
          },
          {
            id: "status",
            header: "Status",
            card: "badges",
            cell: (r) => <StockStatusBadge status={r.statusKey as StockStatus} vendorSupplied={r.vendorSupplied} />,
          },
          { id: "cost", header: "Each", align: "end", hideBelow: "lg", cellClassName: "tabular-nums", cell: (r) => formatMoney(r.unitCost) },
          { id: "value", header: "Value", align: "end", cellClassName: "tabular-nums", cell: (r) => formatMoney(r.value) },
        ]}
      />
    </ReportLayout>
  );
}
