import type { Metadata } from "next";

import { HeadcountReportView } from "@/src/modules/reports/components/headcount-report";
import { getHeadcountReport } from "@/src/modules/reports/data/get-headcount-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = {
  title: "Headcount",
};

export const dynamic = "force-dynamic";

export default async function HeadcountReportPage() {
  await requireReportAccess(findReportDefinition("headcount")!);
  const data = await getHeadcountReport();

  return <HeadcountReportView data={data} />;
}
