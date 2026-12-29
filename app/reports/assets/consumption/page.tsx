import type { Metadata } from "next";

import { StockConsumptionReportView } from "@/src/modules/reports/components/stock-consumption-report";
import { getStockConsumptionReport, parseConsumptionBy, parseConsumptionOnly, parseConsumptionSort } from "@/src/modules/reports/data/get-stock-consumption";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { parseSpendingPeriod } from "@/src/modules/reports/lib/resource-spending";

export const metadata: Metadata = { title: "Stock consumption" };
export const dynamic = "force-dynamic";

export default async function StockConsumptionPage({ searchParams }: { searchParams: Promise<{ period?: string; by?: string; cat?: string; sort?: string; only?: string }> }) {
  await requireReportAccess(findReportDefinition("stock-consumption")!);
  const params = await searchParams;
  return <StockConsumptionReportView data={await getStockConsumptionReport(parseSpendingPeriod(params.period), parseConsumptionBy(params.by), params.cat ?? null, { sort: parseConsumptionSort(params.sort), only: parseConsumptionOnly(params.only) })} />;
}
