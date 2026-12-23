import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { listMovementLines } from "@/src/modules/inventory/data/get-movements";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import type { ReportExportColumn } from "@/src/modules/reports/lib/report-export-table";
import { APP_TIME_ZONE, todayIsoDate } from "@/src/lib/today";

export const dynamic = "force-dynamic";

const TT_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE });

/** Stock movements, one row per line, in the shared report style. */
export async function GET(request: Request) {
  const access = await getInventoryAccess();
  if (!access || !access.can("inventory.export")) return new Response("Not found", { status: 404 });

  const params = new URL(request.url).searchParams;
  const filters = {
    type: params.get("type") ?? undefined,
    q: params.get("q") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    item: params.get("item") ?? undefined,
    asset: params.get("asset") ?? undefined,
    department: params.get("department") ?? undefined,
  };
  const lines = await listMovementLines(access.organizationId, filters);
  const showCost = access.can("inventory.cost.view");

  const columns: ReportExportColumn[] = [
    { header: "Date", key: "date", kind: "date", width: 12 },
    { header: "Number", key: "number", width: 16 },
    { header: "Kind", key: "type", width: 14 },
    { header: "Item", key: "item", width: 32 },
    { header: "Item code", key: "sku", width: 12 },
    { header: "Quantity", key: "quantity", kind: "number", width: 10 },
    { header: "Counted in", key: "unit", width: 10 },
    { header: "As entered", key: "entered", width: 14 },
    { header: "Batch", key: "batch", width: 12 },
    { header: "From", key: "from", width: 24 },
    { header: "To", key: "to", width: 24 },
    { header: "Supplier or for", key: "party", width: 26 },
    { header: "Asset", key: "asset", width: 26 },
    { header: "Equipment type", key: "equipmentType", width: 16 },
    { header: "Brand", key: "brand", width: 14 },
    { header: "Department", key: "department", width: 20 },
    { header: "Reference", key: "reference", width: 16 },
    { header: "Reason", key: "reason", width: 28 },
    ...(showCost
      ? ([
          { header: "Cost each", key: "unitCost", kind: "currency", width: 12 },
          { header: "Value", key: "value", kind: "currency", width: 12 },
        ] satisfies ReportExportColumn[])
      : []),
    { header: "Recorded by", key: "by", width: 20 },
  ];
  const metadata = [
    filters.from || filters.to ? { label: "Dates", value: `${filters.from ?? "start"} to ${filters.to ?? "today"}` } : null,
    filters.type ? { label: "Kind", value: filters.type } : null,
    filters.q ? { label: "Search", value: filters.q } : null,
  ].filter((m): m is { label: string; value: string } => m !== null);

  return respondWithReportExport({
    request,
    table: {
      title: "Stock movements",
      sheetName: "Movements",
      metadata,
      columns,
      rows: lines.map((l) => ({ ...l, date: TT_DATE.format(l.date) })),
      sumColumns: showCost ? ["value"] : undefined,
      emptyMessage: "No movements match.",
    },
    fileNameBase: `stock-movements-${todayIsoDate()}`,
  });
}
