import { getInventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { getStocktake } from "@/src/modules/inventory/data/get-stocktakes";
import { STOCKTAKE_STATUS_LABELS, VARIANCE_REASON_LABELS, isVarianceReason } from "@/src/modules/inventory/lib/stocktakes";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";

export const dynamic = "force-dynamic";

/** One stocktake's lines, expected against counted, in the shared report style. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await getInventoryAccess();
  if (!access || !access.can("inventory.export") || !(access.can("inventory.stocktake") || access.can("inventory.stocktake.approve"))) {
    return new Response("Not found", { status: 404 });
  }
  const { id } = await context.params;
  const s = await getStocktake(access.organizationId, id);
  if (!s) return new Response("Not found", { status: 404 });
  const hideExpected = s.blind && s.status === "COUNTING" && !access.can("inventory.stocktake.approve");

  return respondWithReportExport({
    request,
    table: {
      title: `Stocktake ${s.number}: ${s.title}`,
      sheetName: s.number,
      metadata: [
        { label: "Status", value: STOCKTAKE_STATUS_LABELS[s.status] },
        { label: "Places", value: s.places ? s.places.join(", ") : "Every stock location" },
        { label: "Counted", value: `${s.summary.counted} of ${s.summary.lines}` },
      ],
      columns: [
        { header: "Place", key: "place", width: 26 },
        { header: "Item", key: "item", width: 32 },
        { header: "Item code", key: "sku", width: 12 },
        { header: "Batch", key: "batch", width: 12 },
        { header: "Counted in", key: "unit", width: 10 },
        ...(hideExpected ? [] : [{ header: "Expected", key: "expected", kind: "number" as const, width: 10 }]),
        { header: "Counted", key: "counted", kind: "number", width: 10 },
        ...(hideExpected ? [] : [{ header: "Difference", key: "difference", kind: "number" as const, width: 11 }]),
        { header: "Why", key: "reason", width: 28 },
        { header: "Note", key: "note", width: 28 },
        { header: "Counted by", key: "countedBy", width: 20 },
      ],
      rows: s.lines.map((l) => ({
        place: l.place,
        item: l.item.name,
        sku: l.item.sku,
        batch: l.batch?.number ?? "",
        unit: l.item.unit.name,
        expected: l.expected / 1000,
        counted: l.counted === null ? null : l.counted / 1000,
        difference: l.counted === null ? null : (l.counted - l.expected) / 1000,
        reason: isVarianceReason(l.reason) ? VARIANCE_REASON_LABELS[l.reason] : "",
        note: l.note ?? "",
        countedBy: l.countedBy ?? "",
      })),
      emptyMessage: "Nothing on this count.",
    },
    fileNameBase: `stocktake-${s.number}`,
  });
}
