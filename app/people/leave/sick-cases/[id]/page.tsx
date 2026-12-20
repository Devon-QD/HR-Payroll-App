import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HeartPulse } from "lucide-react";

import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { getSickCase } from "@/src/modules/hr/data/get-sick-case";
import { SickCaseView } from "@/src/modules/hr/components/sick-case-view";

export const metadata: Metadata = { title: "Sick leave case" };
export const dynamic = "force-dynamic";

export default async function SickCasePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, viewer, organizationId] = await Promise.all([params, requireAuthenticatedCapabilities(), requireSessionOrganizationId()]);
  const sickCase = await getSickCase(viewer, organizationId, id);
  if (!sickCase) notFound();
  return (
    <PageShell>
      <BreadcrumbRecordName href={`/people/leave/sick-cases/${sickCase.id}`} name={sickCase.caseNumber} />
      <PageHeader title={`Sick leave case ${sickCase.caseNumber}`} description={`${sickCase.employeeName} · ${sickCase.policyName}, version ${sickCase.policyVersion}`} icon={HeartPulse} />
      <SickCaseView sickCase={sickCase} />
    </PageShell>
  );
}
