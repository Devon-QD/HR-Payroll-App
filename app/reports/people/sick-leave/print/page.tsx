import type { Metadata } from "next";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { SickTablesPrint } from "@/src/modules/hr/components/sick-register-views";
import { loadSickLeaveReport, type SickRegisterParams } from "@/src/modules/hr/data/sick-register-page";
import { buildSickLeaveSummaryTables } from "@/src/modules/hr/lib/sick-register-export";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = { title: "Print sick leave" };
export const dynamic = "force-dynamic";

export default async function SickLeavePrintPage({ searchParams }: { searchParams: Promise<SickRegisterParams> }) {
  await requireReportAccess(findReportDefinition("sick-leave")!);
  const data = await loadSickLeaveReport(await requireSessionOrganizationId(), await searchParams);
  return (
    <ReportPrintPage title="Sick leave" metaLines={data.metadata.map((m) => `${m.label}: ${m.value}`)}>
      <SickTablesPrint tables={buildSickLeaveSummaryTables(data.summary, data.metadata)} />
    </ReportPrintPage>
  );
}
