import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { PayslipAppearanceForm } from "@/src/modules/payroll/components/payslip-appearance-form";
import { PayrollNav } from "@/src/modules/payroll/components/payroll-nav";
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
    throw new Error("Organization is required.");
  }

  const data = await getPayslipAppearancePageData(organizationId);
  const canManage =
    capabilities.can("payroll.manage") || capabilities.can("payroll.setup");

  return (
    <PageShell size="lg">
      <PayrollNav />
      <PageHeader
        title="Payslip appearance"
        description="Background watermark shown on employee payslips. Upload a custom mark, restore the default, or turn it off."
        backHref="/payroll/settings"
        backLabel="Payroll settings"
        actions={
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href="/payroll/settings" />}
          >
            Back to settings
          </Button>
        }
      />
      <PayslipAppearanceForm
        settings={data.settings}
        previewSrc={data.previewSrc}
        canManage={canManage}
      />
    </PageShell>
  );
}
