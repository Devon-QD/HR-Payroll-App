import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { OverflowMenu } from "@/src/components/overflow-menu";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { FinancialInstitutionsManager } from "@/src/modules/payroll/components/financial-institutions-manager";
import { getFinancialInstitutions } from "@/src/modules/payroll/data/get-financial-institutions";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import {
  isPayrollBankingFeatureEnabled,
  PAYROLL_BANKING_FEATURE_FLAGS,
} from "@/src/modules/payroll/lib/payroll-banking-flags";

export const metadata: Metadata = {
  title: "Financial Institutions",
};

export const dynamic = "force-dynamic";

export default async function FinancialInstitutionsSettingsPage() {
  if (
    !(await isPayrollBankingFeatureEnabled(
      PAYROLL_BANKING_FEATURE_FLAGS.PAYROLL_BANKING_ENABLED,
    ))
  ) {
    notFound();
  }

  const capabilities = await requirePayrollViewAccess();
  const canManage =
    capabilities.can("payroll.financial_institutions.manage") ||
    capabilities.can("payroll.manage");

  const institutions = await getFinancialInstitutions();

  return (
    <SettingsSectionChrome
      title="Financial institutions"
      description="Trinidad & Tobago institution directory for employee bank selection. For ACH salary files, use ACH banks & routing."
      actions={
        <OverflowMenu
          label="Institution actions"
          items={[
            {
              key: "ach",
              label: "ACH banks & routing",
              href: "/payroll/settings/ach/banks",
            },
          ]}
        />
      }
    >
      <FinancialInstitutionsManager
        institutions={institutions}
        canManage={canManage}
      />
    </SettingsSectionChrome>
  );
}
