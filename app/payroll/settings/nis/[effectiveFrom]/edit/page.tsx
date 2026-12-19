import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { RateVersionDeleteSection } from "@/src/modules/payroll/components/rate-version-delete-section";
import { getSessionRateVersionUsage } from "@/src/modules/payroll/data/rate-version-usage";
import { NisClassForm } from "@/src/modules/payroll/components/nis-classes-manager";
import { getNisClassesForVersion } from "@/src/modules/payroll/data/get-nis-classes";
import { requirePayrollManageAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { getOpenPayRunsForRateChange } from "@/src/modules/payroll/data/get-open-pay-runs-for-rate-change";

export const metadata: Metadata = {
  title: "Edit NIS Class Schedule",
};

export const dynamic = "force-dynamic";

type EditNisSchedulePageProps = {
  params: Promise<{
    effectiveFrom: string;
  }>;
};

export default async function EditNisSchedulePage({
  params,
}: EditNisSchedulePageProps) {
  await requirePayrollManageAccess();
  // A rate save recalculates open pay runs: the form warns first.
  const openPayRuns = await getOpenPayRunsForRateChange();

  const { effectiveFrom } = await params;
  const classes = await getNisClassesForVersion(decodeURIComponent(effectiveFrom));

  if (classes.length === 0) {
    notFound();
  }

  const first = classes[0];
  const usage = await getSessionRateVersionUsage("nisClasses", first.effectiveFrom);

  return (
    <>
      <NisClassForm
        classes={classes}
        effectiveFrom={first.effectiveFrom}
        effectiveTo={first.effectiveTo}
        versionLabel={first.versionLabel}
        isActive={first.isActive}
        canManage
        openPayRuns={openPayRuns}
      />
      <RateVersionDeleteSection
        kind="nisClasses"
        versionKey={first.effectiveFrom}
        label={usage.version?.label ?? `NIS class schedule from ${first.effectiveFrom}`}
        blockedReason={usage.blockedReason}
      />
    </>
  );
}
