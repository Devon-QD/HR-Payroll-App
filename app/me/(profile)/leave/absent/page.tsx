import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SectionHeading } from "@/src/components/ui/section-heading";
import { todayIsoDate } from "@/src/lib/today";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { AbsenceNoticeForm } from "@/src/modules/governance/components/absence-notice-form";
import { noticesOn } from "@/src/modules/governance/services/absence-notice";
import { NOTICE_KINDS, NOTICE_LABEL } from "@/src/modules/governance/services/absence-notice-subject";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Report an absence" };
export const dynamic = "force-dynamic";

export default async function ReportMyAbsencePage() {
  const viewer = await requireAuthenticatedCapabilities();
  if (!viewer.employeeId || !viewer.can("leave.request") || !(await noticesOn(await requireSessionOrganizationId()))) notFound();
  return (
    <section className="space-y-4">
      <div><SectionHeading>Report an absence</SectionHeading><p className="mt-1 text-sm text-muted-foreground">Tell your office you are not at work. You still apply for leave separately.</p></div>
      <AbsenceNoticeForm people={null} today={todayIsoDate()} reasons={NOTICE_KINDS.map((id) => ({ id, name: NOTICE_LABEL[id] }))} />
    </section>
  );
}
