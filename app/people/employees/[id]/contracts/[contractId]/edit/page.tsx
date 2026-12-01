import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EmploymentContractForm } from "@/src/modules/hr/components/employment-contract-form";
import { getContractLeaveEntitlementDefaults } from "@/src/modules/hr/data/get-contract-leave-entitlement-defaults";
import { getEmployeeFormOptions } from "@/src/modules/hr/data/get-employee-form-data";
import {
  getAllowanceCategories,
  getEmployeeContractHistory,
  getEmploymentContractProfile,
} from "@/src/modules/hr/data/get-employment-contracts";
import { getAttachableJobDescriptions } from "@/src/modules/hr/data/get-job-descriptions";
import { requireContractManageAccess } from "@/src/modules/hr/data/require-people-access";
import { canEditEmploymentContractInPlace } from "@/src/modules/hr/lib/can-edit-employment-contract-in-place";
import {
  getGratuityFallbackPolicyInput,
  getCurrentGratuityPolicy,
  toGratuityPolicyInput,
} from "@/src/modules/payroll/data/get-gratuity-policy";

export const metadata: Metadata = {
  title: "Edit Employment Contract",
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

  const [
    history,
    sourceContract,
    allowanceCategories,
    leaveEntitlementDefaults,
    departments,
    gratuityPolicyRecord,
  ] = await Promise.all([
    getEmployeeContractHistory(id),
    getEmploymentContractProfile(id, contractId),
    getAllowanceCategories(),
    getContractLeaveEntitlementDefaults(id),
    getEmployeeFormOptions(),
    getCurrentGratuityPolicy(),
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

  const jobDescriptions = await getAttachableJobDescriptions(
    sourceContract.jobDescriptionId ? [sourceContract.jobDescriptionId] : [],
  );

  const gratuityPolicy = gratuityPolicyRecord
    ? toGratuityPolicyInput(gratuityPolicyRecord)
    : (await getGratuityFallbackPolicyInput());

  return (
    <EmploymentContractForm
      history={history}
      sourceContract={sourceContract}
      allowanceCategories={allowanceCategories}
      leaveEntitlementDefaults={leaveEntitlementDefaults}
      departments={departments}
      jobDescriptions={jobDescriptions}
      mode="edit"
      gratuityPolicy={gratuityPolicy}
    />
  );
}
