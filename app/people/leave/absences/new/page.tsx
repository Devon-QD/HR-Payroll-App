import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UserRoundX } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { todayIsoDate } from "@/src/lib/today";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { AbsenceNoticeForm } from "@/src/modules/governance/components/absence-notice-form";
import { reportablePeople } from "@/src/modules/governance/data/absence-notices";
import { noticesOn } from "@/src/modules/governance/services/absence-notice";
import { NOTICE_KINDS, NOTICE_LABEL } from "@/src/modules/governance/services/absence-notice-subject";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Report an absence for someone" };
export const dynamic = "force-dynamic";

export default async function ReportAbsencePage() {
  const [viewer, organizationId] = await Promise.all([requireAuthenticatedCapabilities(), requireSessionOrganizationId()]);
  const [people, on] = await Promise.all([reportablePeople(viewer, organizationId), noticesOn(organizationId)]);
  if (!on || !people.length) notFound();
  return (
    <PageShell>
      <PageHeader title="Report an absence for someone" description="For a person who phoned in, or who has no account." icon={UserRoundX} />
      <AbsenceNoticeForm people={people} today={todayIsoDate()} reasons={NOTICE_KINDS.map((id) => ({ id, name: NOTICE_LABEL[id] }))} />
    </PageShell>
  );
}
