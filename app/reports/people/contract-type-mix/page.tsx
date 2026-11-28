import type { Metadata } from "next";

import { ContractTypeMixReportView } from "@/src/modules/reports/components/contract-type-mix-report";
import { getContractTypeMixReport } from "@/src/modules/reports/data/get-contract-type-mix-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = {
  title: "Contract type mix",
};

export const dynamic = "force-dynamic";

export default async function ContractTypeMixReportPage() {
  await requireReportAccess(findReportDefinition("contract-type-mix")!);
  const data = await getContractTypeMixReport();

  return <ContractTypeMixReportView data={data} />;
}
