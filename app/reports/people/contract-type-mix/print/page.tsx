import type { Metadata } from "next";

import {
  ContractTypeMixPrintContent,
  contractTypeMixMetaLines,
} from "@/src/modules/reports/components/print/phase1-report-print-content";
import { getContractTypeMixReport } from "@/src/modules/reports/data/get-contract-type-mix-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = {
  title: "Print contract type mix",
};

export const dynamic = "force-dynamic";

export default async function ContractTypeMixPrintPage() {
  await requireReportAccess(findReportDefinition("contract-type-mix")!);
  const data = await getContractTypeMixReport();

  return (
    <ReportPrintPage
      title="Contract type mix"
      metaLines={contractTypeMixMetaLines(data)}
    >
      <ContractTypeMixPrintContent data={data} />
    </ReportPrintPage>
  );
}
