import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UserRoundX } from "lucide-react";

import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { AbsenceNoticeView } from "@/src/modules/governance/components/absence-notice-view";
import { getNotice } from "@/src/modules/governance/data/absence-notices";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Absence notice" };
export const dynamic = "force-dynamic";

export default async function AbsenceNoticePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, viewer, organizationId] = await Promise.all([params, requireAuthenticatedCapabilities(), requireSessionOrganizationId()]);
  const notice = await getNotice(viewer, organizationId, id);
  if (!notice) notFound();
  return (
    <PageShell>
      <BreadcrumbRecordName href={`/people/leave/absences/${notice.id}`} name={notice.employeeName} />
      <PageHeader title="Absence notice" description={notice.own ? "Your office has been sent this." : `Sent for ${notice.employeeName}.`} icon={UserRoundX} />
      <AbsenceNoticeView notice={notice} />
    </PageShell>
  );
}
