import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { RateVersionDeleteSection } from "@/src/modules/payroll/components/rate-version-delete-section";
import { getSessionRateVersionUsage } from "@/src/modules/payroll/data/rate-version-usage";
import { HealthSurchargeConfigForm } from "@/src/modules/payroll/components/health-surcharge-config-form";
import { getHealthSurchargeConfig } from "@/src/modules/payroll/data/get-health-surcharge-config";
import { requirePayrollManageAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { getOpenPayRunsForRateChange } from "@/src/modules/payroll/data/get-open-pay-runs-for-rate-change";

export const metadata: Metadata = {
  title: "Edit Health Surcharge",
};

export const dynamic = "force-dynamic";

type EditHealthPageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditHealthConfigPage({
  params,
}: EditHealthPageProps) {
  await requirePayrollManageAccess();
  // A rate save recalculates open pay runs: the form warns first.
  const openPayRuns = await getOpenPayRunsForRateChange();
  const { id } = await params;
  const config = await getHealthSurchargeConfig(id);

  if (!config) {
    notFound();
  }

  const usage = await getSessionRateVersionUsage("health", id);

  return (
    <>
      <HealthSurchargeConfigForm config={config} canManage openPayRuns={openPayRuns} />
      <RateVersionDeleteSection
        kind="health"
        versionKey={id}
        label={usage.version?.label ?? "Health Surcharge rates"}
        blockedReason={usage.blockedReason}
      />
    </>
  );
}
