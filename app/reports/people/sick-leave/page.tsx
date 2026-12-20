import type { Metadata } from "next";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { SickLeaveReportView } from "@/src/modules/hr/components/sick-register-views";
import { loadSickLeaveReport, type SickRegisterParams } from "@/src/modules/hr/data/sick-register-page";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = { title: "Sick leave" };
export const dynamic = "force-dynamic";

export default async function SickLeaveReportPage({ searchParams }: { searchParams: Promise<SickRegisterParams> }) {
  await requireReportAccess(findReportDefinition("sick-leave")!);
  const data = await loadSickLeaveReport(await requireSessionOrganizationId(), await searchParams);
  return <SickLeaveReportView summary={data.summary} filters={{ department: data.department }} departments={data.departments} />;
}
