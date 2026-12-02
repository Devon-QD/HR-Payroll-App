import type { Metadata } from "next";

import {
  PayrollReadinessDirectory,
  type PayrollReadinessView,
} from "@/src/modules/payroll/components/payroll-readiness-directory";
import { PageAlert } from "@/src/components/ui/page-alert";
import { getPayrollReadiness } from "@/src/modules/payroll/data/get-payroll-readiness";
import { getTaxYearChecklist } from "@/src/modules/payroll/data/get-tax-year-checklist";
import { TaxYearChecklistCard } from "@/src/modules/payroll/components/tax-year-checklist-card";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { parsePayRunPayeeGroup } from "@/src/modules/payroll/lib/pay-run-payee-group";

export const metadata: Metadata = {
  title: "Payroll · Readiness",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  payeeGroup?: string;
  view?: string;
}>;

function parseReadinessView(value: string | undefined): PayrollReadinessView {
  if (value === "ready" || value === "blocked") {
    return value;
  }
  return "all";
}

export default async function PayrollPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const payeeGroup = parsePayRunPayeeGroup(params.payeeGroup);
  const view = parseReadinessView(params.view);

  const [capabilities, data, checklist] = await Promise.all([
    requirePayrollViewAccess(),
    getPayrollReadiness({
      ...(payeeGroup ? { workforceCategories: [payeeGroup] } : {}),
    }),
    getTaxYearChecklist(),
  ]);
  const canManage = capabilities.canAny("payroll.setup", "payroll.manage");

  return (
    <>
      {checklist ? (
        <TaxYearChecklistCard
          checklist={checklist}
          canManage={
            canManage || capabilities.can("payroll.tax_profile.manage")
          }
        />
      ) : null}
      {data.taxYearWarnings.length > 0 && !checklist ? (
        <PageAlert
          severity="information"
          title={`Tax year ${data.taxYear ?? ""} configuration`}
          className="mb-4"
        >
          {data.taxYearWarnings.join(" ")}
        </PageAlert>
      ) : null}
      <PayrollReadinessDirectory
        data={data}
        payeeGroup={payeeGroup}
        view={view}
        canManage={canManage}
        canImportPaymentInstructions={capabilities.canAny(
          "payroll.payment_instructions.import",
          "payroll.manage",
        )}
      />
    </>
  );
}
