import type { Metadata } from "next";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { HoursMonth } from "@/src/modules/payroll/components/hours-month";
import { getHoursMonth, monthBounds } from "@/src/modules/payroll/data/get-time-sheets";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { defaultMonthlyPeriodKey } from "@/src/modules/payroll/lib/pay-period";

export const metadata: Metadata = {
  title: "Payroll · Hours",
};

export const dynamic = "force-dynamic";

export default async function PayrollHoursPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const capabilities = await requirePayrollViewAccess();
  const params = await searchParams;
  const requested = typeof params.month === "string" ? params.month : "";
  const bounds = monthBounds(requested) ?? monthBounds(defaultMonthlyPeriodKey())!;
  const organizationId = await getSessionOrganizationId();
  const rows = organizationId ? await getHoursMonth(organizationId, bounds.periodKey) : [];
  return <HoursMonth periodKey={bounds.periodKey} monthName={bounds.name} rows={rows} canManage={capabilities.can("payroll.manage")} />;
}
