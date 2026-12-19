import type { Metadata } from "next";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";

import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { PayslipAppearanceForm } from "@/src/modules/payroll/components/payslip-appearance-form";
import { getPayslipAppearancePageData } from "@/src/modules/payroll/data/get-payslip-appearance";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Payslip appearance",
};

export const dynamic = "force-dynamic";

export default async function PayslipAppearanceSettingsPage() {
  const capabilities = await requirePayrollViewAccess();
  const currentUser = await getCurrentUser();
  const organizationId = currentUser?.organizationId;
  if (!organizationId) {
    throw new Error("We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more.");
  }

  const data = await getPayslipAppearancePageData(organizationId);
  const canManage =
    capabilities.can("payroll.manage") || capabilities.can("payroll.setup");

  return (
    <SettingsSectionChrome
        title="Payslip appearance"
        description="Watermark, print format, and the lines shown on employee payslips. The print format is for this organisation."
    >
      <PayslipAppearanceForm
        settings={data.settings}
        previewSrc={data.previewSrc}
        canManage={canManage}
      />
    </SettingsSectionChrome>
  );
}
