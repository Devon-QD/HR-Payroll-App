import type { Metadata } from "next";

import { todayIsoDate } from "@/src/lib/today";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { SickLeavePayView } from "@/src/modules/hr/components/sick-register-views";
import { getSickLeavePay } from "@/src/modules/hr/data/get-sick-case-register";
import { requireReportAccess } from "@/src/modules/reports/data/require-reports-access";
import { findReportDefinition } from "@/src/modules/reports/lib/report-definitions";

export const metadata: Metadata = { title: "Sick leave pay" };
export const dynamic = "force-dynamic";

export default async function SickLeavePayPage() {
  await requireReportAccess(findReportDefinition("sick-leave-pay")!);
  const rows = await getSickLeavePay(await requireSessionOrganizationId(), todayIsoDate());
  return <SickLeavePayView rows={rows} />;
}
