import type { Metadata } from "next";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { MinimumWageSettings } from "@/src/modules/payroll/components/minimum-wage-settings";
import { getMinimumWageRates } from "@/src/modules/payroll/data/get-pay-run-problems";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { TT_MINIMUM_WAGE_DEFAULT } from "@/src/modules/payroll/lib/minimum-wage";

export const metadata: Metadata = {
  title: "Minimum wage",
};

export const dynamic = "force-dynamic";

export default async function MinimumWageSettingsPage() {
  const capabilities = await requirePayrollViewAccess();
  const organizationId = await getSessionOrganizationId();
  const { rates, saved } = organizationId ? await getMinimumWageRates(organizationId) : { rates: [...TT_MINIMUM_WAGE_DEFAULT], saved: false };
  return <MinimumWageSettings rates={rates} saved={saved} canManage={capabilities.can("payroll.manage")} />;
}
