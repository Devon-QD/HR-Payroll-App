import type { Metadata } from "next";
import { Suspense } from "react";

import { PayeTaxDirectory } from "@/src/modules/payroll/components/paye-tax-config-form";
import { getPayeTaxConfigs } from "@/src/modules/payroll/data/get-paye-tax-config";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { RateChangeResultToast } from "@/src/modules/payroll/components/rate-change-confirm";

export const metadata: Metadata = {
  title: "PAYE Configuration",
};

export const dynamic = "force-dynamic";

export default async function PayeSettingsPage() {
  const capabilities = await requirePayrollViewAccess();
  const configs = await getPayeTaxConfigs();

  return (
    <>
      {/* After a save: says which open pay runs it recalculated. */}
      <Suspense fallback={null}>
        <RateChangeResultToast />
      </Suspense>
      <PayeTaxDirectory
        configs={configs}
        canManage={capabilities.can("payroll.manage")}
      />
    </>
  );
}
