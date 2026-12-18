import { requireConsumablesView } from "@/src/modules/consumables/data/consumables-access";
import { listMovements } from "@/src/modules/consumables/data/get-consumables";
import { isMovementKind, MOVEMENT_LABELS } from "@/src/modules/consumables/lib/consumable-rules";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Supplies movements as Excel, with the page's filters. */
export async function GET(request: Request) {
  const access = await requireConsumablesView();
  const p = new URL(request.url).searchParams;
  const kind = p.get("kind");
  const from = p.get("from");
  const to = p.get("to");
  const rows = await listMovements(access.organizationId, {
    itemId: p.get("item") || undefined,
    locationId: p.get("store") || undefined,
    kind: kind && isMovementKind(kind) ? kind : undefined,
    assetId: p.get("machine") || undefined,
    from: from && DATE.test(from) ? from : undefined,
    to: to && DATE.test(to) ? to : undefined,
  });
  return respondWithReportExport({
    request,
    fileNameBase: "supplies-movements",
    table: {
      title: "Consumables movements",
      sheetName: "Movements",
      emptyMessage: "No movements match these filters.",
      metadata: [
        { label: "From", value: from || "The start" },
        { label: "To", value: to || "Today" },
        { label: "Movements", value: String(rows.length) },
      ],
      columns: [
        { header: "Date", key: "date", kind: "date", width: 12 },
        { header: "Kind", key: "kind", width: 14 },
        { header: "Item", key: "item", width: 30 },
        { header: "Colour", key: "colour", width: 10 },
        { header: "Quantity", key: "quantity", kind: "integer", width: 10 },
        { header: "Unit cost", key: "unitCost", kind: "currency", width: 12 },
        { header: "Value", key: "value", kind: "currency", width: 12 },
        { header: "Store", key: "store", width: 18 },
        { header: "To or from", key: "counterpart", width: 30 },
        { header: "Department", key: "department", width: 20 },
        { header: "Page count", key: "meter", kind: "integer", width: 12 },
        { header: "Reference", key: "reference", width: 16 },
        { header: "Reason", key: "reason", width: 18 },
        { header: "Note", key: "note", width: 30 },
        { header: "By", key: "by", width: 20 },
      ],
      sumColumns: ["value"],
      rows: rows.map((r) => ({
        date: r.occurredAt.slice(0, 10),
        kind: MOVEMENT_LABELS[r.kind],
        item: r.itemName,
        colour: r.colour ? r.colour.charAt(0) + r.colour.slice(1).toLowerCase() : null,
        quantity: r.quantity,
        unitCost: r.unitCost,
        value: r.unitCost === null ? null : Math.abs(r.quantity) * r.unitCost,
        store: r.storeName,
        counterpart: r.counterpart,
        department: r.departmentName,
        meter: r.meterReading,
        reference: r.orderNumber ?? r.reference,
        reason: r.reason,
        note: r.note,
        by: r.byName,
      })),
    },
  });
}
