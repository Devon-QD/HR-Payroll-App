import type { Metadata } from "next";

import { LeaveRegisterReportView } from "@/src/modules/reports/components/leave-register-report";
import {
  getLeaveRegisterReport,
  readLeaveRegisterSearch,
} from "@/src/modules/reports/data/get-leave-register-report";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = {
  title: "Leave register",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function LeaveRegisterReportPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const capabilities = await requireReportAccess(findReportDefinition("leave-register")!);
  const data = await getLeaveRegisterReport(readLeaveRegisterSearch(await searchParams), capabilities);

  return <LeaveRegisterReportView data={data} />;
}
