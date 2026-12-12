import type { Metadata } from "next";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";

import { PayrollComponentsManager } from "@/src/modules/payroll/components/payroll-components-manager";
import { getPayrollComponentDefinitions } from "@/src/modules/payroll/data/get-payroll-recurring-components";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Recurring Components",
};

export const dynamic = "force-dynamic";

export default async function PayrollComponentsSettingsPage() {
  const capabilities = await requirePayrollViewAccess();
  const canManage =
    capabilities.can("payroll.setup") || capabilities.can("payroll.manage");

  const definitions = await getPayrollComponentDefinitions(
    capabilities.userId,
  );

  return (
    <SettingsSectionChrome
        title="Deduction & earning types"
        description="Loan, garnishment, pension installment, voluntary deduction, and recurring earning masters."
    >
      <PayrollComponentsManager
        definitions={definitions}
        canManage={canManage}
      />
    </SettingsSectionChrome>
  );
}
