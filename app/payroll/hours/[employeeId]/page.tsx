import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { TimeSheetEditor } from "@/src/modules/payroll/components/time-sheet-editor";
import { getTimeSheetDetail, monthBounds } from "@/src/modules/payroll/data/get-time-sheets";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { defaultMonthlyPeriodKey } from "@/src/modules/payroll/lib/pay-period";

export const metadata: Metadata = {
  title: "Payroll · Hours",
};

export const dynamic = "force-dynamic";

export default async function TimeSheetPage({
  params,
  searchParams,
}: {
  params: Promise<{ employeeId: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const capabilities = await requirePayrollViewAccess();
  const [{ employeeId }, query] = await Promise.all([params, searchParams]);
  const requested = typeof query.month === "string" ? query.month : "";
  const periodKey = (monthBounds(requested) ?? monthBounds(defaultMonthlyPeriodKey())!).periodKey;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) notFound();
  const detail = await getTimeSheetDetail(organizationId, employeeId, periodKey);
  if (!detail) notFound();
  return <TimeSheetEditor detail={detail} canManage={capabilities.can("payroll.manage")} currentUserId={capabilities.userId} />;
}
