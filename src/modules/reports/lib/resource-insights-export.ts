import { isoDateInTimeZone } from "@/src/lib/today";
import type { FigureFormat } from "@/src/modules/reports/lib/insights-story";
import type { ReportExportColumn, ReportExportTable } from "@/src/modules/reports/lib/report-export-table";
import {
  resourceHeadlines,
  resourceKeyFigures,
  type ResourceFacts,
} from "@/src/modules/reports/lib/resource-insights-story";
import { breakdown, monthName } from "@/src/modules/reports/lib/summary-report-tables";

const UNIT: Record<FigureFormat, string> = { count: "", percent: "%", money: "TTD", days: "days", years: "years" };

/**
 * Assets and stock insights as a workbook: the key figures beside a year
 * earlier first, then the monthly trends, then one sheet per breakdown on
 * the page. Only what the viewer may see; stock values only with cost access.
 */
export function buildResourceInsightsExportTables(view: {
  current: ResourceFacts;
  previous: ResourceFacts | null;
  stockCost: boolean;
}): ReportExportTable[] {
  const { current: data, previous, stockCost } = view;
  const { months, assets, stock } = data;
  const period = `${monthName(months[0]!)} to ${monthName(months[months.length - 1]!)}`;
  const today = isoDateInTimeZone(new Date());
  const figures = resourceKeyFigures(data, previous);
  const headlines = resourceHeadlines(data, previous);
  const covers = { label: "Period", value: period };
  const asOf = { label: "As of", value: today };
  const stockKind = stockCost ? ("currency" as const) : ("integer" as const);
  const stockFigure = stockCost ? "Value at cost" : "Times given out";

  const keyFiguresTable: ReportExportTable = {
    title: "Assets and stock insights",
    sheetName: "Key figures",
    metadata: [
      covers,
      ...(previous ? [{ label: "Compared with", value: `${monthName(previous.months[0]!)} to ${monthName(previous.months[previous.months.length - 1]!)}` }] : []),
      { label: "Figures marked today", value: `Taken on ${today}; no year-earlier figure is kept` },
    ],
    columns: [
      { header: "Measure", key: "measure", width: 28 },
      { header: "This period", key: "value", kind: "number", plainWhole: true, width: 14 },
      { header: "A year earlier", key: "previous", kind: "number", plainWhole: true, width: 14 },
      { header: "Change", key: "change", kind: "number", plainWhole: true, width: 12 },
      { header: "Unit", key: "unit", width: 8 },
      { header: "How it is worked out", key: "definition", width: 56 },
    ],
    emphasis: "value",
    rows: [
      ...figures.map((figure) => ({
        measure: figure.today ? `${figure.label} (today)` : figure.label,
        value: figure.value,
        previous: figure.previous,
        change: figure.value == null || figure.previous == null ? null : Math.round((figure.value - figure.previous) * 100) / 100,
        unit: UNIT[figure.format],
        definition: figure.definition,
      })),
      ...headlines.map((line, index) => ({ measure: index === 0 ? "What stands out" : "", definition: line.text })),
    ],
  };

  const trendColumns: ReportExportColumn[] = [
    { header: "Month", key: "month", width: 18 },
    ...(assets
      ? ([
          { header: "Assets added", key: "added", kind: "integer" },
          { header: "Purchases", key: "purchases", kind: "currency" },
          { header: "Maintenance cost", key: "maintenance", kind: "currency" },
          { header: "Maintenance jobs", key: "jobs", kind: "integer" },
        ] satisfies ReportExportColumn[])
      : []),
    ...(stock
      ? ([
          { header: "Stock issues", key: "issues", kind: "integer" },
          ...(stock.issuedValueByMonth ? ([{ header: "Given out at cost", key: "issued", kind: "currency" }] satisfies ReportExportColumn[]) : []),
          ...(stock.receivedValueByMonth ? ([{ header: "Received at cost", key: "received", kind: "currency" }] satisfies ReportExportColumn[]) : []),
          { header: "Stock requests", key: "requests", kind: "integer" },
        ] satisfies ReportExportColumn[])
      : []),
  ];
  const trends: ReportExportTable = {
    title: "Monthly trends",
    sheetName: "Monthly trends",
    metadata: [covers],
    groups: { month: "Month", ...(assets ? { added: "Assets" } : {}), ...(stock ? { issues: "Stock" } : {}) },
    columns: trendColumns,
    sumColumns: trendColumns.slice(1).map((column) => column.key),
    rows: months.map((month, index) => ({
      month: monthName(month),
      added: assets?.addedByMonth[index],
      purchases: assets?.purchaseCostByMonth[index],
      maintenance: assets?.maintenanceCostByMonth[index],
      jobs: assets?.maintenanceJobsByMonth[index],
      issues: stock?.issuesByMonth[index],
      issued: stock?.issuedValueByMonth?.[index],
      received: stock?.receivedValueByMonth?.[index],
      requests: stock?.requestsByMonth[index],
    })),
  };

  const strip = (rows: { label: string; value: number }[]) => rows.map(({ label, value }) => ({ label, value }));
  return [
    keyFiguresTable,
    trends,
    ...(assets
      ? [
          breakdown({ title: "Assets in service by type", sheetName: "Assets by type", label: "Type", figure: "Assets", kind: "integer", rows: strip(assets.byCategory), covers: asOf, emptyMessage: "No assets yet." }),
          breakdown({ title: "Assets in service by department", sheetName: "Assets by department", label: "Department", figure: "Assets", kind: "integer", rows: strip(assets.byDepartment), covers: asOf, emptyMessage: "No assets yet." }),
          breakdown({ title: "Assets in service by status", sheetName: "Assets by status", label: "Status", figure: "Assets", kind: "integer", rows: strip(assets.byStatus), covers: asOf, emptyMessage: "No assets yet." }),
          breakdown({ title: "Assets that cost the most", sheetName: "Top asset costs", label: "Asset", figure: "Purchase + maintenance", kind: "currency", rows: strip(assets.topCost), covers, emptyMessage: "No purchases or maintenance in this period." }),
        ]
      : []),
    ...(stock
      ? [
          breakdown({ title: "Top items given out", sheetName: "Top stock items", label: "Item", figure: stockFigure, kind: stockKind, rows: strip(stock.topItems), covers, emptyMessage: "No stock given out in this period." }),
          breakdown({ title: "Stock given out by department", sheetName: "Stock by department", label: "Department", figure: stockFigure, kind: stockKind, rows: strip(stock.byDepartment), covers, emptyMessage: "No stock given out in this period." }),
          breakdown({ title: "Stock given out to", sheetName: "Stock by recipient", label: "Given to", figure: stockFigure, kind: stockKind, rows: strip(stock.byRecipient), covers, emptyMessage: "No stock given out in this period." }),
          breakdown({ title: "Stock given out to machines, by equipment type", sheetName: "Stock by equipment type", label: "Equipment type", figure: stockFigure, kind: stockKind, rows: strip(stock.byEquipmentType), covers, emptyMessage: "No stock given out to machines in this period." }),
          breakdown({ title: "Stock given out to machines, by brand", sheetName: "Stock by brand", label: "Brand", figure: stockFigure, kind: stockKind, rows: strip(stock.byBrand), covers, emptyMessage: "No stock given out to machines in this period." }),
        ]
      : []),
  ];
}
