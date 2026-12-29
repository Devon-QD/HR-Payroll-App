import type { StockConsumptionReport } from "@/src/modules/reports/data/get-stock-consumption";
import type { ReportExportTable } from "@/src/modules/reports/lib/report-export-table";
import { spendingRangeLabel } from "@/src/modules/reports/lib/resource-spending-export";
import { CONSUMPTION_BY_LABELS } from "@/src/modules/reports/lib/stock-consumption";
import { inkHex, paceText, type ShareRow } from "@/src/modules/reports/lib/stock-consumption-detail";
import { monthLabel } from "@/src/modules/reports/lib/insights-math";

export function buildStockConsumptionExportTable(data: StockConsumptionReport): ReportExportTable {
  const byItem = data.by === "item";
  const labels = CONSUMPTION_BY_LABELS[data.by];
  return {
    title: "Stock consumption",
    sheetName: "Consumption",
    emptyMessage: "No stock was given out in this period.",
    metadata: [
      { label: "Period", value: spendingRangeLabel(data, "All time") },
      { label: "Kind of stock", value: data.category?.name ?? "All stock" },
      { label: "Grouped by", value: labels.grouped },
      ...(data.only ? [{ label: "Only", value: data.only.label }] : []),
      { label: "Issues", value: String(data.totals.issues) },
      ...(data.showsCost ? [] : [{ label: "Value", value: "Not shown: needs View stock costs" }]),
    ],
    columns: [
      { header: labels.header, key: "label", width: 28 },
      ...(labels.detail ? [{ header: labels.detail, key: "detail", width: 24 }] : []),
      ...(byItem ? [{ header: "Quantity", key: "quantity", kind: "number" as const, width: 12 }, { header: "Unit", key: "unit", width: 10 }] : []),
      { header: "Issues", key: "issues", kind: "integer" as const, width: 10 },
      { header: "How often", key: "pace", width: 16 },
      ...(data.showsCost ? [{ header: "Value", key: "value", kind: "currency" as const, width: 14 }] : []),
    ],
    rows: data.rows.map((r) => ({ label: r.label, detail: r.detail ?? "", quantity: r.quantity ?? undefined, unit: r.unit ?? "", issues: r.issues, pace: paceText(r.everyDays, r.issues), value: r.value ?? undefined })),
    totalsRow: data.rows.length === 0 ? undefined : { label: "Total", value: data.totals.value ?? undefined },
  };
}

/** The table above, then a sheet per chart and the pace of each item. */
export function buildStockConsumptionExportTables(data: StockConsumptionReport): ReportExportTable[] {
  const d = data.detail;
  const unit = d.unit ?? "units";
  const meta = [
    { label: "Period", value: spendingRangeLabel(data, "All time") },
    { label: "Kind of stock", value: data.category?.name ?? "All stock" },
    ...(data.only ? [{ label: "Only", value: data.only.label }] : []),
  ];
  const share = (title: string, sheetName: string, header: string, rows: ShareRow[], empty: string, accents = false): ReportExportTable => ({
    title,
    sheetName,
    emptyMessage: empty,
    metadata: meta,
    columns: [
      { header, key: "label", width: 30 },
      { header: `Given out (${unit})`, key: "units", kind: "number", width: 16 },
      { header: "Share %", key: "share", kind: "number", width: 14, bar: true },
      { header: "Issues", key: "issues", kind: "integer", width: 10 },
    ],
    rows: rows.map((r) => ({ label: r.label, units: r.units, share: r.share, issues: r.issues })),
    sumColumns: ["units", "issues"],
    ...(accents ? { rowAccents: rows.map((r) => inkHex(r.label)) } : {}),
  });
  return [
    buildStockConsumptionExportTable(data),
    {
      title: "Stock given out each month",
      sheetName: "Each month",
      metadata: [...meta, { label: "Per month", value: `${d.perMonth} ${unit}` }, { label: "How often", value: paceText(d.everyDays, d.issues) || "Nothing given out" }],
      columns: [
        { header: "Month", key: "month", width: 14 },
        { header: `Given out (${unit})`, key: "units", kind: "number", width: 16 },
        { header: "Issues", key: "issues", kind: "integer", width: 10 },
      ],
      rows: d.months.map((m, i) => ({ month: monthLabel(m, true), units: d.monthlyUnits[i], issues: d.monthlyIssues[i] })),
      sumColumns: ["units", "issues"],
    },
    share("Stock given out by colour", "By colour", "Colour", d.byColour, "Nothing given out in this period.", true),
    share("Stock given out by department", "By department", "Department", d.byDepartment, "Nothing given out in this period."),
    share("Stock given out to people", "By person", "Person", d.byPerson, "Nothing was given out to a person in this period."),
    share("Stock given out for machines", "By machine", "Machine", d.byMachine, "Nothing was given out for a machine in this period."),
    {
      title: "How fast each item goes",
      sheetName: "How fast",
      emptyMessage: "Nothing given out in this period.",
      metadata: [...meta, { label: "Lasts about", value: "Stock on hand now, at the pace over the period" }],
      columns: [
        { header: "Item", key: "name", width: 30 },
        { header: "Given out", key: "units", kind: "number", width: 12 },
        { header: "Unit", key: "unit", width: 10 },
        { header: "Issues", key: "issues", kind: "integer", width: 10 },
        { header: "How often", key: "pace", width: 16 },
        { header: "Per month", key: "perMonth", kind: "number", width: 12 },
        { header: "Last given out", key: "last", kind: "date", width: 14 },
        { header: "On hand", key: "onHand", kind: "number", width: 12 },
        { header: "Lasts about (months)", key: "monthsLeft", kind: "number", width: 18 },
      ],
      rows: d.items.map((i) => ({
        name: i.name,
        units: i.units,
        unit: i.unit,
        issues: i.issues,
        pace: paceText(i.everyDays, i.issues),
        perMonth: i.perMonth,
        last: i.lastIssued,
        onHand: i.onHand ?? undefined,
        monthsLeft: i.monthsLeft ?? undefined,
      })),
    },
    ...(data.equipment
      ? [
          {
            title: "Equipment given out by department",
            sheetName: "Equipment",
            emptyMessage: "No equipment was given to people in this period.",
            metadata: [{ label: "Period", value: spendingRangeLabel(data, "All time") }],
            columns: [
              { header: "Department", key: "label", width: 30 },
              { header: "Given out", key: "given", kind: "integer" as const, width: 12 },
              { header: "Replaced one they had", key: "replaced", kind: "integer" as const, width: 22 },
              { header: "How often", key: "pace", width: 16 },
            ],
            rows: data.equipment.map((r) => ({ label: r.label, given: r.given, replaced: r.replaced, pace: paceText(r.everyDays, r.given) })),
            sumColumns: ["given", "replaced"],
          },
        ]
      : []),
  ];
}
