import type { Metadata } from "next";

import { getLifecycleOverviewPage } from "@/src/modules/hr/data/get-lifecycle-overview-page";
import { LifecycleOutstandingReportView } from "@/src/modules/reports/components/lifecycle-outstanding-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = { title: "Outstanding lifecycle requirements" };
export const dynamic = "force-dynamic";

export default async function LifecycleReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await requireReportAccess(findReportDefinition("lifecycle-outstanding")!);
  return <LifecycleOutstandingReportView page={await getLifecycleOverviewPage(viewer, await searchParams)} />;
}
