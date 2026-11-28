import type { Metadata } from "next";

import { StartersLeaversReportView } from "@/src/modules/reports/components/starters-leavers-report";
import { getStartersLeaversReport } from "@/src/modules/reports/data/get-starters-leavers-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = {
  title: "Starters & leavers",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ dateFrom?: string; dateTo?: string }>;

export default async function StartersLeaversReportPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireReportAccess(findReportDefinition("starters-leavers")!);
  const params = await searchParams;
  const data = await getStartersLeaversReport({
    dateFrom: typeof params.dateFrom === "string" ? params.dateFrom : undefined,
    dateTo: typeof params.dateTo === "string" ? params.dateTo : undefined,
  });

  return <StartersLeaversReportView data={data} />;
}
