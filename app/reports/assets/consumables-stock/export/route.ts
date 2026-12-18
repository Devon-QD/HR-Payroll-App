import { notFound } from "next/navigation";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getStockReport } from "@/src/modules/consumables/data/get-stock-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

/** Consumables on hand as Excel, for one store or all. */
export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("supplies-stock")!);
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) notFound();
  const data = await getStockReport(organizationId, new URL(request.url).searchParams.get("store"));
  return respondWithReportExport({
    request,
    fileNameBase: "consumables-on-hand",
    table: {
      title: "Consumables on hand",
      sheetName: "On hand",
      emptyMessage: "No stock recorded yet.",
      metadata: [
        { label: "Store", value: data.store?.name ?? "All stores" },
        { label: "Value", value: `TT$${data.totals.value.toFixed(2)}` },
      ],
      columns: [
        { header: "Item", key: "name", width: 30 },
        { header: "Category", key: "category", width: 16 },
        { header: "Part number", key: "partNumber", width: 14 },
        { header: "Store", key: "store", width: 18 },
        { header: "Shelf", key: "shelf", width: 8 },
        { header: "On hand", key: "onHand", kind: "integer", width: 10 },
        { header: "On order", key: "onOrder", kind: "integer", width: 10 },
        { header: "Low", key: "low", kind: "integer", width: 8 },
        { header: "Reorder at", key: "reorderPoint", kind: "integer", width: 10 },
        { header: "Maximum", key: "max", kind: "integer", width: 10 },
        { header: "Status", key: "status", width: 16 },
        { header: "Cost each", key: "unitCost", kind: "currency", width: 12 },
        { header: "Value", key: "value", kind: "currency", width: 12 },
      ],
      sumColumns: ["onHand", "onOrder", "value"],
      rows: data.rows.map((r) => ({
        name: r.name,
        category: r.category,
        partNumber: r.partNumber,
        store: r.store,
        shelf: r.shelf,
        onHand: r.onHand,
        onOrder: r.onOrder,
        low: r.low,
        reorderPoint: r.reorderPoint,
        max: r.max,
        status: r.status,
        unitCost: r.unitCost,
        value: r.value,
      })),
    },
  });
}
