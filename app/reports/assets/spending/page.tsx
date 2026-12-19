import type { Metadata } from "next";

import { ResourceSpendingReportView } from "@/src/modules/reports/components/resource-spending-report";
import { getResourceSpendingReport } from "@/src/modules/reports/data/get-resource-spending";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { parseSpendingPeriod } from "@/src/modules/reports/lib/resource-spending";

export const metadata: Metadata = { title: "Resource spending" };
export const dynamic = "force-dynamic";

export default async function ResourceSpendingPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  await requireReportAccess(findReportDefinition("resource-spending")!);
  const params = await searchParams;
  return <ResourceSpendingReportView data={await getResourceSpendingReport(parseSpendingPeriod(params.period))} />;
}
