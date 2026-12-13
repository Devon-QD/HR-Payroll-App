import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { ProbationPlanCard } from "@/src/modules/hr/components/probation-plan-form";
import { getPlanPage } from "@/src/modules/hr/data/get-probation-plan";
import { requireContractManageAccess } from "@/src/modules/hr/data/require-people-access";
import { probationDecisionHref } from "@/src/modules/hr/lib/probation-decision";

export const metadata: Metadata = { title: "Probation plan" };
export const dynamic = "force-dynamic";

export default async function ProbationPlanPage({ params }: { params: Promise<{ id: string; contractId: string }> }) {
  const viewer = await requireContractManageAccess();
  const { id, contractId } = await params;
  // Nobody reads the reviews of their own probation here.
  if (viewer.employeeId === id) notFound();
  const page = await getPlanPage(await requireSessionOrganizationId(), id, contractId);
  if (!page) notFound();
  return (
    <PageShell>
      <PeoplePageHeader
        title="Probation plan"
        description={`${page.name} · ${page.jobTitle} · probation to ${formatDisplayDate(page.endsOn)}`}
        actions={
          <>
            {page.positionId && viewer.can("people.manage") ? <Button variant="outline" nativeButton={false} render={<Link href={`/people/structure/positions/${page.positionId}`} />}>Position and job description</Button> : null}
            {page.live ? <Button variant="outline" nativeButton={false} render={<Link href={probationDecisionHref(id, contractId)} />}>Record decision</Button> : <Button variant="outline" nativeButton={false} render={<Link href={`/people/employees/${id}/contracts/${contractId}`} />}>Back to the contract</Button>}
          </>
        }
      />
      <ProbationPlanCard key={page.plan?.seen ?? "new"} page={page} />
    </PageShell>
  );
}
