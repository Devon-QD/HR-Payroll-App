import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PayeTaxConfigForm } from "@/src/modules/payroll/components/paye-tax-config-form";
import { getPayeTaxConfig } from "@/src/modules/payroll/data/get-paye-tax-config";
import { requirePayrollManageAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { getOpenPayRunsForRateChange } from "@/src/modules/payroll/data/get-open-pay-runs-for-rate-change";

export const metadata: Metadata = {
  title: "Edit PAYE configuration",
};

export const dynamic = "force-dynamic";

type EditPayePageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditPayeConfigPage({
  params,
}: EditPayePageProps) {
  await requirePayrollManageAccess();
  // A rate save recalculates open pay runs: the form warns first.
  const openPayRuns = await getOpenPayRunsForRateChange();
  const { id } = await params;
  const config = await getPayeTaxConfig(id);

  if (!config) {
    notFound();
  }

  return <PayeTaxConfigForm config={config} canManage openPayRuns={openPayRuns} />;
}
