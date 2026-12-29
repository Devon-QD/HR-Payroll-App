import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getActivity } from "@/src/modules/assets/data/get-activity";
import { HISTORY_GROUP_LABELS } from "@/src/modules/assets/lib/resource-history";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { respondWithReportExport } from "@/src/modules/reports/lib/export-response";

export const dynamic = "force-dynamic";

/** Activity for the chosen days, one row for each thing that happened. Never a cost. */
export async function GET(request: Request) {
  const [asked, stockAsked] = await Promise.all([getAssetAccess(), getStockAccess()]);
  // Only what they may download: equipment, supplies or both.
  const access = asked?.can("view") && asked.can("export") ? asked : null;
  const stock = stockAsked?.can("inventory.export") ? stockAsked : null;
  const organizationId = access?.organizationId ?? stock?.organizationId;
  if (!organizationId) return new Response("Not found", { status: 404 });
  const params = new URL(request.url).searchParams;
  const read = (name: string) => params.get(name) ?? undefined;
  const { events, from, to } = await getActivity(organizationId, access, stock, { q: read("q"), from: read("from"), to: read("to") });
  return respondWithReportExport({
    request,
    table: {
      title: "Activity",
      sheetName: "Activity",
      metadata: [{ label: "Dates", value: `${from} to ${to}` }, ...(read("q") ? [{ label: "Search", value: read("q")! }] : [])],
      columns: [
        { header: "Date", key: "on", kind: "date", width: 12 },
        { header: "Kind", key: "kind", width: 20 },
        { header: "Asset number", key: "number", width: 16 },
        { header: "Item", key: "item", width: 30 },
        { header: "What happened", key: "title", width: 40 },
        { header: "Details", key: "detail", width: 50 },
        { header: "Recorded by", key: "by", width: 22 },
      ],
      rows: events.map((event) => ({ on: event.on, kind: HISTORY_GROUP_LABELS[event.group], number: event.asset?.number ?? "", item: event.asset?.name ?? "", title: event.title, detail: event.detail ?? "", by: event.by ?? "" })),
      emptyMessage: "Nothing happened in this period.",
    },
    fileNameBase: `activity-${from}-to-${to}`,
  });
}
