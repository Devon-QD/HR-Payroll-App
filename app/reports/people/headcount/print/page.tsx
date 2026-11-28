import type { Metadata } from "next";

import {
  HeadcountPrintContent,
  headcountMetaLines,
} from "@/src/modules/reports/components/print/phase1-report-print-content";
import { getHeadcountReport } from "@/src/modules/reports/data/get-headcount-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = {
  title: "Print headcount",
};

export const dynamic = "force-dynamic";

export default async function HeadcountPrintPage() {
  await requireReportAccess(findReportDefinition("headcount")!);
  const data = await getHeadcountReport();

  return (
    <ReportPrintPage title="Headcount" metaLines={headcountMetaLines(data)}>
      <HeadcountPrintContent data={data} />
    </ReportPrintPage>
  );
}
