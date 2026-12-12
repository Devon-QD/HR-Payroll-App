import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { SettingsPageTabs } from "@/src/components/settings/settings-page-tabs";
import { Td4PayItemsForm } from "@/src/modules/payroll/components/td4-pay-items-form";
import { getTd4PayItems } from "@/src/modules/payroll/data/get-td4-pay-items";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";

export const metadata: Metadata = { title: "TD4 pay items" };
export const dynamic = "force-dynamic";

/** Payroll settings → TD4 pay items: which TD4 field each pay item is reported in. */
export default async function Td4PayItemsPage() {
  const capabilities = await requirePayrollViewAccess();
  const organization = await resolvePayrollOrganization();
  const items = await getTd4PayItems(organization.id);
  return (
    <PageShell size="lg">
      <PageHeader title="TD4 pay items" description="Where each pay item is reported on employees' TD4 certificates and the e-Tax file." />
      <SettingsPageTabs />
      <p className="mb-4 text-sm text-muted-foreground">
        The TD4 itself is under{" "}
        <Link href="/reports/payroll/td4" className="text-primary underline-offset-4 hover:underline">
          Reports → TD4 and annual return
        </Link>
        . Changes apply to every year&apos;s TD4 straight away.
      </p>
      <Td4PayItemsForm items={items} canChange={capabilities.canAny("payroll.setup", "payroll.manage")} />
    </PageShell>
  );
}
