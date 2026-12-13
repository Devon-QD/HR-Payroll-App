import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { ProbationDecisionForm } from "@/src/modules/hr/components/probation-decision-form";
import { getEmploymentContractProfile } from "@/src/modules/hr/data/get-employment-contracts";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ProbationReviewSummary } from "@/src/modules/hr/components/probation-review-summary";
import { getProbationPlan } from "@/src/modules/hr/data/get-probation-plan";
import { getProbationDecisions } from "@/src/modules/hr/data/get-probation-decisions";
import { requireContractManageAccess } from "@/src/modules/hr/data/require-people-access";
import { canUseRegistryForAuthority } from "@/src/modules/hr/data/can-use-registry-for-authority";

export const metadata: Metadata = {
  title: "Probation decision",
};

export const dynamic = "force-dynamic";

export default async function ProbationDecisionPage({
  params,
}: {
  params: Promise<{ id: string; contractId: string }>;
}) {
  await requireContractManageAccess();
  const { id, contractId } = await params;
  const contract = await getEmploymentContractProfile(id, contractId);
  if (!contract) notFound();

  const [decisions, plan] = await Promise.all([getProbationDecisions(contractId), getProbationPlan(await requireSessionOrganizationId(), id, contractId)]);
  const settled = decisions.some((row) => !row.withdrawn && row.outcome !== "EXTEND");
  if (!contract.isCurrent || contract.status !== "ACTIVE" || !contract.probationEndDate || settled) {
    redirect(`/people/employees/${id}/contracts/${contractId}`);
  }

  const today = todayIsoDate();
  return (
    <ProbationDecisionForm
      contract={{
        id: contract.id,
        employeeId: id,
        employeeName: `${contract.employee.firstName} ${contract.employee.lastName}`,
        employeeNumber: contract.employee.employeeNumber,
        startDate: contract.startDate,
        endDate: contract.endDate,
        probationEndDate: contract.probationEndDate,
        updatedAt: contract.updatedAt,
      }}
      probationText={`Probation ${contract.probationEndDate < today ? "ended" : "ends"} ${formatDisplayDate(contract.probationEndDate)}`}
      canUseRegistry={await canUseRegistryForAuthority()}
      today={today}
      reviews={plan ? <ProbationReviewSummary plan={plan} editHref={`/people/employees/${id}/contracts/${contractId}/probation-plan`} /> : undefined}
    />
  );
}
