import type { Metadata } from "next";

import { StatutoryWhatIfWorkspace } from "@/src/modules/payroll/components/statutory-what-if-workspace";
import { getPayeTaxConfigs } from "@/src/modules/payroll/data/get-paye-tax-config";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { getStatutoryWhatIfOptions } from "@/src/modules/payroll/data/run-statutory-what-if";
import { PAYROLL_SALARY_VISIBILITY_CAPABILITIES } from "@/src/modules/payroll/lib/statutory-what-if-request";

export const metadata: Metadata = {
  title: "Statutory What-if",
};

export const dynamic = "force-dynamic";

export default async function StatutoryWhatIfPage() {
  const capabilities = await requirePayrollViewAccess();
  const [options, payeConfigs] = await Promise.all([
    getStatutoryWhatIfOptions(),
    getPayeTaxConfigs(),
  ]);

  return (
    <StatutoryWhatIfWorkspace
      periods={(options?.periods ?? []).map((period) => ({
        value: period.id,
        label: `${period.name}${period.status === "CLOSED" ? " (closed)" : ""}`,
        periodEnd: period.periodEnd,
      }))}
      nisVersions={(options?.nisVersions ?? []).map((version) => ({
        value: version.effectiveFrom,
        label: version.versionLabel
          ? `${version.versionLabel} (from ${version.effectiveFrom})`
          : `From ${version.effectiveFrom}`,
      }))}
      healthConfigs={(options?.healthConfigs ?? []).map((config) => ({
        value: config.id,
        label: config.versionLabel
          ? `${config.versionLabel} (from ${config.effectiveFrom})`
          : `From ${config.effectiveFrom}`,
      }))}
      payeConfigs={payeConfigs}
      perEmployeeVisible={capabilities.canAny(
        ...PAYROLL_SALARY_VISIBILITY_CAPABILITIES,
      )}
    />
  );
}
