import { todayIsoDate } from "@/src/lib/today";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { NisClassForm } from "@/src/modules/payroll/components/nis-classes-manager";
import { getNisClassesForVersion } from "@/src/modules/payroll/data/get-nis-classes";
import { requirePayrollManageAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { TT_NIS_2027_CLASSES } from "@/src/modules/payroll/lib/nis-seed-data";
import { getOpenPayRunsForRateChange } from "@/src/modules/payroll/data/get-open-pay-runs-for-rate-change";

export const metadata: Metadata = {
  title: "New NIS class schedule",
};

export const dynamic = "force-dynamic";

type NewNisSchedulePageProps = {
  searchParams: Promise<{
    copyFrom?: string;
  }>;
};

function defaultClassesFromSeed() {
  return TT_NIS_2027_CLASSES.map((row, index) => ({
    id: `seed-${index}`,
    classCode: row.classCode,
    monthlyMin: row.monthlyMin.toFixed(2),
    monthlyMax: row.monthlyMax?.toFixed(2) ?? null,
    employeeWeeklyAmount: row.employeeWeeklyAmount.toFixed(2),
    employerWeeklyAmount: row.employerWeeklyAmount.toFixed(2),
    effectiveFrom: "",
    effectiveTo: null,
    versionLabel: "2027",
    isActive: true,
  }));
}

export default async function NewNisSchedulePage({
  searchParams,
}: NewNisSchedulePageProps) {
  await requirePayrollManageAccess();
  // A rate save recalculates open pay runs: the form warns first.
  const openPayRuns = await getOpenPayRunsForRateChange();

  const { copyFrom } = await searchParams;
  const sourceClasses = copyFrom
    ? await getNisClassesForVersion(copyFrom)
    : [];

  const classes =
    sourceClasses.length > 0 ? sourceClasses : defaultClassesFromSeed();

  if (copyFrom && sourceClasses.length === 0) {
    notFound();
  }

  const today = todayIsoDate();

  return (
    <NisClassForm
      classes={classes.map((row) => ({
        ...row,
        effectiveFrom: today,
        effectiveTo: null,
        versionLabel: row.versionLabel ?? null,
      }))}
      effectiveFrom={today}
      effectiveTo={null}
      versionLabel={null}
      isActive
      sourceEffectiveFrom={copyFrom ?? null}
      canManage
      openPayRuns={openPayRuns}
    />
  );
}
