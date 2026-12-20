import type { Metadata } from "next";

import { todayIsoDate } from "@/src/lib/today";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { SickTablesPrint } from "@/src/modules/hr/components/sick-register-views";
import { getSickLeavePay } from "@/src/modules/hr/data/get-sick-case-register";
import { buildSickLeavePayExportTable } from "@/src/modules/hr/lib/sick-register-export";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = { title: "Print sick leave pay" };
export const dynamic = "force-dynamic";

export default async function SickLeavePayPrintPage() {
  await requireReportAccess(findReportDefinition("sick-leave-pay")!);
  const today = todayIsoDate();
  const rows = await getSickLeavePay(await requireSessionOrganizationId(), today);
  return (
    <ReportPrintPage title="Sick leave pay" metaLines={[`As at ${today}`]} wide>
      <SickTablesPrint tables={[buildSickLeavePayExportTable(rows, [{ label: "As at", value: today }])]} />
    </ReportPrintPage>
  );
}
