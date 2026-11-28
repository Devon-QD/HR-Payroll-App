import type { Metadata } from "next";

import {
  StartersLeaversPrintContent,
  startersLeaversMetaLines,
} from "@/src/modules/reports/components/print/phase1-report-print-content";
import { getStartersLeaversReport } from "@/src/modules/reports/data/get-starters-leavers-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = {
  title: "Print starters & leavers",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ dateFrom?: string; dateTo?: string }>;

export default async function StartersLeaversPrintPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireReportAccess(findReportDefinition("starters-leavers")!);
  const params = await searchParams;
  const data = await getStartersLeaversReport({
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
  });

  return (
    <ReportPrintPage
      title="Starters & leavers"
      metaLines={startersLeaversMetaLines(data)}
    >
      <StartersLeaversPrintContent data={data} />
    </ReportPrintPage>
  );
}
