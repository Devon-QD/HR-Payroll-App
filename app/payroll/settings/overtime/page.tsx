import type { Metadata } from "next";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { OvertimeSettings } from "@/src/modules/payroll/components/overtime-settings";
import { getOvertimeRules } from "@/src/modules/payroll/data/get-overtime-rules";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { TT_OVERTIME_DEFAULT } from "@/src/modules/payroll/lib/overtime-rules";

export const metadata: Metadata = {
  title: "Overtime",
};

export const dynamic = "force-dynamic";

export default async function OvertimeSettingsPage() {
  const capabilities = await requirePayrollViewAccess();
  const organizationId = await getSessionOrganizationId();
  const { versions, saved } = organizationId
    ? await getOvertimeRules(organizationId)
    : { versions: structuredClone([...TT_OVERTIME_DEFAULT]), saved: false };
  return <OvertimeSettings versions={versions} saved={saved} canManage={capabilities.can("payroll.manage")} />;
}
