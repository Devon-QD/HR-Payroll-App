import { notFound } from "next/navigation";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getUsageReport, parseUsagePeriod } from "@/src/modules/consumables/data/get-usage-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { respondWithReportPackExport } from "@/src/modules/reports/lib/export-response";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

/** Consumables usage as Excel: one sheet each for machines, colours, departments and items. */
export async function GET(request: Request) {
  await requireReportAccess(findReportDefinition("supplies-usage")!);
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) notFound();
  const p = new URL(request.url).searchParams;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain" }).format(new Date());
  const period = parseUsagePeriod({ period: p.get("period") ?? undefined, from: p.get("from") ?? undefined, to: p.get("to") ?? undefined }, today);
  const data = await getUsageReport(organizationId, period);
  const metadata = [
    { label: "Period", value: `${period.from} to ${period.to}` },
    { label: "Items used", value: String(data.total.units) },
  ];
  return respondWithReportPackExport({
    request,
    fileNameBase: `consumables-usage-${period.from}-${period.to}`,
    tables: [
      {
        title: "Consumables usage by machine",
        sheetName: "Machines",
        metadata,
        emptyMessage: "Nothing was issued to a machine in this period.",
        columns: [
          { header: "Machine", key: "label", width: 28 },
          { header: "Asset number", key: "assetNumber", width: 16 },
          { header: "Place", key: "place", width: 20 },
          { header: "Items", key: "units", kind: "integer", width: 10 },
          { header: "Black", key: "black", kind: "integer", width: 8 },
          { header: "Cyan", key: "cyan", kind: "integer", width: 8 },
          { header: "Magenta", key: "magenta", kind: "integer", width: 9 },
          { header: "Yellow", key: "yellow", kind: "integer", width: 8 },
          { header: "Cost", key: "cost", kind: "currency", width: 12 },
          { header: "Pages", key: "pages", kind: "integer", width: 10 },
          { header: "Cost per page", key: "costPerPage", kind: "number", width: 12 },
          { header: "Early swaps", key: "early", kind: "integer", width: 10 },
        ],
        sumColumns: ["units", "black", "cyan", "magenta", "yellow", "cost", "early"],
        rows: data.machines.map((m) => ({
          label: m.label,
          assetNumber: m.assetNumber,
          place: m.place,
          units: m.units,
          black: m.colour.BLACK ?? 0,
          cyan: m.colour.CYAN ?? 0,
          magenta: m.colour.MAGENTA ?? 0,
          yellow: m.colour.YELLOW ?? 0,
          cost: m.cost,
          pages: m.pages,
          costPerPage: m.costPerPage === null ? null : Math.round(m.costPerPage * 10000) / 10000,
          early: m.early,
        })),
      },
      {
        title: "Consumables usage by colour",
        sheetName: "Colours",
        metadata,
        emptyMessage: "No coloured supplies used.",
        columns: [
          { header: "Colour", key: "label", width: 14 },
          { header: "Items", key: "units", kind: "integer", width: 10 },
          { header: "Cost", key: "cost", kind: "currency", width: 12 },
        ],
        sumColumns: ["units", "cost"],
        rows: data.colours.map((c) => ({ label: c.label, units: c.units, cost: c.cost })),
      },
      {
        title: "Consumables usage by department",
        sheetName: "Departments",
        metadata,
        emptyMessage: "Nothing used.",
        columns: [
          { header: "Department", key: "name", width: 28 },
          { header: "Items", key: "units", kind: "integer", width: 10 },
          { header: "Cost", key: "cost", kind: "currency", width: 12 },
          { header: "Budget", key: "budget", kind: "currency", width: 12 },
          { header: "Left", key: "left", kind: "currency", width: 12 },
        ],
        sumColumns: ["units", "cost", "budget", "left"],
        rows: data.departments.map((d) => ({
          name: d.name,
          units: d.units,
          cost: d.cost,
          budget: d.budget,
          left: d.budget === null ? null : d.budget - d.cost,
        })),
      },
      {
        title: "Consumables usage by item",
        sheetName: "Items",
        metadata,
        emptyMessage: "Nothing used.",
        columns: [
          { header: "Item", key: "name", width: 30 },
          { header: "Category", key: "category", width: 16 },
          { header: "Colour", key: "colour", width: 10 },
          { header: "Items", key: "units", kind: "integer", width: 10 },
          { header: "Cost", key: "cost", kind: "currency", width: 12 },
        ],
        sumColumns: ["units", "cost"],
        rows: data.items.map((i) => ({
          name: i.name,
          category: i.category,
          colour: i.colour ? i.colour.charAt(0) + i.colour.slice(1).toLowerCase() : null,
          units: i.units,
          cost: i.cost,
        })),
      },
    ],
  });
}
