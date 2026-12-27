import type { Metadata } from "next";
import { getCollectiveAgreementOptions } from "@/src/modules/hr/data/get-collective-agreement-options";
import { notFound } from "next/navigation";

import { getContractFormEmploymentSetup } from "@/src/modules/employment-config/data/get-employment-form-setup";
import { EmploymentContractForm } from "@/src/modules/hr/components/employment-contract-form";
import { getContractLeaveEntitlementDefaults, getContractProfileAmounts } from "@/src/modules/hr/data/get-contract-leave-entitlement-defaults";
import { getEmployeeFormOptions } from "@/src/modules/hr/data/get-employee-form-data";
import {
  getAllowanceCategories,
  getEmployeeContractHistory,
} from "@/src/modules/hr/data/get-employment-contracts";
import { requireContractManageAccess } from "@/src/modules/hr/data/require-people-access";
import {
  getGratuityFallbackPolicyInput,
  getCurrentGratuityPolicy,
  toGratuityPolicyInput,
} from "@/src/modules/payroll/data/get-gratuity-policy";
import { requireEmployeeInSessionOrganization } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "New employment contract",
};

export const dynamic = "force-dynamic";

export default async function NewEmploymentContractPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  await requireContractManageAccess();

  const { id } = await params;

  await requireEmployeeInSessionOrganization(id);
  const [
    history,
    allowanceCategories,
    leaveEntitlementDefaults,
    departments,
    gratuityPolicyRecord,
    employmentSetup,
  ] = await Promise.all([
    getEmployeeContractHistory(id),
    getAllowanceCategories(),
    getContractLeaveEntitlementDefaults(id),
    getEmployeeFormOptions(),
    getCurrentGratuityPolicy(),
    getContractFormEmploymentSetup({ employeeId: id, sourceContractId: null }),
  ]);

  if (!history) {
    notFound();
  }

  const gratuityPolicy = gratuityPolicyRecord
    ? toGratuityPolicyInput(gratuityPolicyRecord)
    : (await getGratuityFallbackPolicyInput());

  return (
    <EmploymentContractForm
      history={history}
      allowanceCategories={allowanceCategories}
      leaveEntitlementDefaults={leaveEntitlementDefaults}
      profileAmounts={await getContractProfileAmounts(id)}
      departments={departments}
      mode="create"
      employment={employmentSetup}
      gratuityPolicy={gratuityPolicy}
      collectiveAgreements={await getCollectiveAgreementOptions(null)}
    />
  );
}
