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
  getEmploymentContractProfile,
} from "@/src/modules/hr/data/get-employment-contracts";
import { requireContractManageAccess } from "@/src/modules/hr/data/require-people-access";
import { canEditEmploymentContractInPlace } from "@/src/modules/hr/lib/can-edit-employment-contract-in-place";
import {
  getGratuityFallbackPolicyInput,
  getCurrentGratuityPolicy,
  toGratuityPolicyInput,
} from "@/src/modules/payroll/data/get-gratuity-policy";
import { requireEmployeeInSessionOrganization } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Edit employment contract",
};

export const dynamic = "force-dynamic";

export default async function EditEmploymentContractPage({
  params,
}: {
  params: Promise<{
    id: string;
    contractId: string;
  }>;
}) {
  await requireContractManageAccess();

  const { id, contractId } = await params;

  await requireEmployeeInSessionOrganization(id);

  const [
    history,
    sourceContract,
    allowanceCategories,
    leaveEntitlementDefaults,
    departments,
    gratuityPolicyRecord,
    employmentSetup,
  ] = await Promise.all([
    getEmployeeContractHistory(id),
    getEmploymentContractProfile(id, contractId),
    getAllowanceCategories(),
    getContractLeaveEntitlementDefaults(id),
    getEmployeeFormOptions(),
    getCurrentGratuityPolicy(),
    getContractFormEmploymentSetup({ employeeId: id, sourceContractId: contractId }),
  ]);

  if (!history || !sourceContract) {
    notFound();
  }

  if (
    !canEditEmploymentContractInPlace({
      status: sourceContract.status,
      isCurrent: sourceContract.isCurrent,
      startDate: sourceContract.startDate,
    })
  ) {
    notFound();
  }


  const gratuityPolicy = gratuityPolicyRecord
    ? toGratuityPolicyInput(gratuityPolicyRecord)
    : (await getGratuityFallbackPolicyInput());

  return (
    <EmploymentContractForm
      history={history}
      sourceContract={sourceContract}
      allowanceCategories={allowanceCategories}
      leaveEntitlementDefaults={leaveEntitlementDefaults}
      profileAmounts={await getContractProfileAmounts(id, contractId)}
      departments={departments}
      mode="edit"
      employment={employmentSetup}
      gratuityPolicy={gratuityPolicy}
      collectiveAgreements={await getCollectiveAgreementOptions(sourceContract?.collectiveAgreementId)}
    />
  );
}
