import type { Metadata } from "next";

import {
  remittanceKitMetaLines,
  StatutoryRemittanceKitPrintContent,
} from "@/src/modules/payroll/components/print/payroll-report-print-content";
import { getStatutoryRemittanceKit } from "@/src/modules/payroll/data/get-statutory-remittance-kit";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = {
  title: "Print month-end remittance kit",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ month?: string }>;

export default async function StatutoryRemittanceKitPrintPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const capabilities = await requireReportAccess(
    findReportDefinition("statutory-remittance-kit")!,
  );
  const params = await searchParams;
  const data = await getStatutoryRemittanceKit({
    periodKey: typeof params.month === "string" ? params.month : undefined,
    actorUserId: capabilities.userId,
  });

  return (
    <ReportPrintPage
      title="Month-end remittance kit"
      metaLines={remittanceKitMetaLines(data)}
      wide
    >
      <StatutoryRemittanceKitPrintContent data={data} />
    </ReportPrintPage>
  );
}
