import type { Metadata } from "next";

import {
  LeaveRegisterPrintContent,
  leaveRegisterMetaLines,
} from "@/src/modules/reports/components/print/leave-register-print";
import {
  getLeaveRegisterReport,
  readLeaveRegisterSearch,
} from "@/src/modules/reports/data/get-leave-register-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";
import { ReportPrintPage } from "@/src/modules/reports/lib/report-print-page";

export const metadata: Metadata = {
  title: "Print leave register",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LeaveRegisterPrintPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const capabilities = await requireReportAccess(findReportDefinition("leave-register")!);
  const data = await getLeaveRegisterReport(readLeaveRegisterSearch(await searchParams), capabilities);

  return (
    <ReportPrintPage
      title={data.employee ? `Leave statement · ${data.employee.displayName}` : "Leave register"}
      metaLines={leaveRegisterMetaLines(data)}
    >
      <LeaveRegisterPrintContent data={data} />
    </ReportPrintPage>
  );
}
