import type { Metadata } from "next";
import { Suspense } from "react";

import { HealthSurchargeDirectory } from "@/src/modules/payroll/components/health-surcharge-config-form";
import { getHealthSurchargeConfigs } from "@/src/modules/payroll/data/get-health-surcharge-config";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { RateChangeResultToast } from "@/src/modules/payroll/components/rate-change-confirm";

export const metadata: Metadata = {
  title: "Health Surcharge",
};

export const dynamic = "force-dynamic";

export default async function HealthSettingsPage() {
  const capabilities = await requirePayrollViewAccess();
  const configs = await getHealthSurchargeConfigs();

  return (
    <>
      {/* After a save: says which open pay runs it recalculated. */}
      <Suspense fallback={null}>
        <RateChangeResultToast />
      </Suspense>
      <HealthSurchargeDirectory
        configs={configs}
        canManage={capabilities.can("payroll.manage")}
      />
    </>
  );
}
