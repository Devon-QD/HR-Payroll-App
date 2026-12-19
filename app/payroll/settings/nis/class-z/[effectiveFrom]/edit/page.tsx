import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { RateVersionDeleteSection } from "@/src/modules/payroll/components/rate-version-delete-section";
import { getSessionRateVersionUsage } from "@/src/modules/payroll/data/rate-version-usage";
import { NisClassZRateForm } from "@/src/modules/payroll/components/nis-class-z-manager";
import { getNisClassZRatesForVersion } from "@/src/modules/payroll/data/get-nis-class-z-rates";
import { requirePayrollManageAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { getOpenPayRunsForRateChange } from "@/src/modules/payroll/data/get-open-pay-runs-for-rate-change";

export const metadata: Metadata = {
  title: "Edit Class Z rate schedule",
};

export const dynamic = "force-dynamic";

type EditClassZSchedulePageProps = {
  params: Promise<{
    effectiveFrom: string;
  }>;
};

export default async function EditClassZSchedulePage({
  params,
}: EditClassZSchedulePageProps) {
  await requirePayrollManageAccess();
  // A rate save recalculates open pay runs: the form warns first.
  const openPayRuns = await getOpenPayRunsForRateChange();

  const { effectiveFrom } = await params;
  const rates = await getNisClassZRatesForVersion(
    decodeURIComponent(effectiveFrom),
  );

  if (rates.length === 0) {
    notFound();
  }

  const first = rates[0];
  const usage = await getSessionRateVersionUsage("nisClassZ", first.effectiveFrom);

  return (
    <>
      <NisClassZRateForm
        rates={rates}
        effectiveFrom={first.effectiveFrom}
        effectiveTo={first.effectiveTo}
        versionLabel={first.versionLabel}
        isActive={first.isActive}
        canManage
        openPayRuns={openPayRuns}
      />
      <RateVersionDeleteSection
        kind="nisClassZ"
        versionKey={first.effectiveFrom}
        label={usage.version?.label ?? `NIS Class Z rates from ${first.effectiveFrom}`}
        blockedReason={usage.blockedReason}
      />
    </>
  );
}
