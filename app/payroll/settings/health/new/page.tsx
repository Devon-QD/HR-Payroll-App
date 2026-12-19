import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { HealthSurchargeConfigForm } from "@/src/modules/payroll/components/health-surcharge-config-form";
import { getHealthSurchargeConfig } from "@/src/modules/payroll/data/get-health-surcharge-config";
import { requirePayrollManageAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { getOpenPayRunsForRateChange } from "@/src/modules/payroll/data/get-open-pay-runs-for-rate-change";

export const metadata: Metadata = {
  title: "New Health Surcharge config",
};

export const dynamic = "force-dynamic";

type NewHealthPageProps = {
  searchParams: Promise<{ copyFrom?: string }>;
};

export default async function NewHealthConfigPage({
  searchParams,
}: NewHealthPageProps) {
  await requirePayrollManageAccess();
  // A rate save recalculates open pay runs: the form warns first.
  const openPayRuns = await getOpenPayRunsForRateChange();
  const { copyFrom } = await searchParams;
  const source = copyFrom ? await getHealthSurchargeConfig(copyFrom) : null;

  if (copyFrom && !source) {
    notFound();
  }

  return (
    <HealthSurchargeConfigForm
      config={source}
      sourceId={copyFrom ?? null}
      canManage
      openPayRuns={openPayRuns}
    />
  );
}
