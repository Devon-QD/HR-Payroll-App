import type { Metadata } from "next";

import { SickTablesPrint } from "@/src/modules/hr/components/sick-register-views";
import { loadSickRegisterPage, type SickRegisterParams } from "@/src/modules/hr/data/sick-register-page";
import { buildSickRegisterExportTable } from "@/src/modules/hr/lib/sick-register-export";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = { title: "Print sick leave cases" };
export const dynamic = "force-dynamic";

export default async function SickCasesPrintPage({ searchParams }: { searchParams: Promise<SickRegisterParams> }) {
  const data = await loadSickRegisterPage(await searchParams);
  return (
    <ReportPrintPage title="Sick leave cases" metaLines={data.metadata.map((m) => `${m.label}: ${m.value}`)} wide>
      <SickTablesPrint tables={[buildSickRegisterExportTable(data.rows, data.metadata)]} />
    </ReportPrintPage>
  );
}
