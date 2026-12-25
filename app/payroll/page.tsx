import type { Metadata } from "next";

import { PayrollReadinessDirectory } from "@/src/modules/payroll/components/payroll-readiness-directory";
import { parseReadinessView } from "@/src/modules/payroll/lib/payroll-readiness-view";
import { PageAlert } from "@/src/components/ui/page-alert";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getNextPayRun } from "@/src/modules/payroll/data/get-next-pay-run";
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
  const organizationId = capabilities.can("payroll.manage") ? await getSessionOrganizationId() : null;
  const nextRun = organizationId ? await getNextPayRun(organizationId) : null;
  const yearCard = checklist ? (
    <TaxYearChecklistCard
      checklist={checklist}
      canManage={canManage || capabilities.can("payroll.tax_profile.manage")}
    />
  ) : null;
  // Missing rates hold up everyone in January, so they come first. TD1s are in the list itself.
  const ratesMissing = checklist ? !(checklist.paye.hasYear && checklist.healthSurcharge.hasYear && checklist.nis.hasYear) : false;

  return (
    <>
      {ratesMissing ? yearCard : null}
      {data.taxYearWarnings.length > 0 && !checklist ? (
        <PageAlert
          severity="information"
          title={`Tax year ${data.taxYear ?? ""} configuration`}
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
        nextRun={nextRun}
      />
      {ratesMissing ? null : yearCard}
    </>
  );
}
