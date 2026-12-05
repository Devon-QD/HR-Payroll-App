import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { AccountingExportForm } from "@/src/modules/payroll/components/accounting-export-form";
import { getAccountingExportSettings } from "@/src/modules/payroll/data/accounting-export";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";

export const metadata: Metadata = { title: "Accounting export" };
export const dynamic = "force-dynamic";

/** Payroll settings → Accounting export: chart-of-accounts mapping for the payroll journal. */
export default async function AccountingExportPage() {
  const capabilities = await requirePayrollViewAccess();
  const organization = await resolvePayrollOrganization();
  const settings = await getAccountingExportSettings(organization.id);
  return (
    <PageShell size="lg">
      <PageHeader
        title="Accounting export"
        description="Which accounts each part of payroll is posted to in your accounting system."
      />
      <p className="mb-4 text-sm text-muted-foreground">
        The journal itself is under{" "}
        <Link href="/reports/payroll/journal" className="text-primary underline-offset-4 hover:underline">
          Reports → Payroll journal
        </Link>
        , by month or pay run, for QuickBooks Online, Xero or any system that imports a CSV.
      </p>
      <AccountingExportForm settings={settings} canChange={capabilities.canAny("payroll.setup", "payroll.manage")} />
    </PageShell>
  );
}
