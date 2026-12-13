import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { UserRoundX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CollectionTemplate, DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { formatDisplayDateTime } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { NoticeStatus, noticeSpan } from "@/src/modules/governance/components/absence-notice-view";
import { listNotices, reportablePeople } from "@/src/modules/governance/data/absence-notices";
import { noticesOn } from "@/src/modules/governance/services/absence-notice";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Absence notices" };
export const dynamic = "force-dynamic";

export default async function AbsenceNoticesPage() {
  const [viewer, organizationId] = await Promise.all([requireAuthenticatedCapabilities(), requireSessionOrganizationId()]);
  const [notices, people, on] = await Promise.all([listNotices(viewer, organizationId), reportablePeople(viewer, organizationId), noticesOn(organizationId)]);
  if (!notices.length && !people.length) notFound();
  const report = on && people.length ? <Button nativeButton={false} size="sm" render={<Link href="/people/leave/absences/new" />}>Report for someone</Button> : null;
  return (
    <CollectionTemplate title="Absence notices" description="People who told the office they are absent. Leave is applied for separately." actions={<div className="flex flex-wrap gap-2"><Button nativeButton={false} variant="outline" size="sm" render={<Link href="/people/leave/approvals" />}>Leave approvals</Button>{report}</div>} summary={`${notices.length} ${notices.length === 1 ? "notice" : "notices"}`}>
      <DataTable
        caption="Absence notices"
        rows={notices}
        getRowId={(n) => n.id}
        rowHref={(n) => `/people/leave/absences/${n.id}`}
        rowLabel={(n) => `Open the absence notice for ${n.employeeName}`}
        url={{ basePath: "/people/leave/absences", params: {} }}
        empty={<EmptyState icon={UserRoundX} title="No absence notices" description={on ? "Nobody has reported an absence." : "Give Absence notices a workflow in Workflow Studio to start using them."} />}
        columns={[
          { id: "employee", header: "Employee", card: "title", cell: (n) => <span className="font-medium">{n.employeeName}</span> },
          { id: "dates", header: "Dates", cell: (n) => noticeSpan(n) },
          { id: "reason", header: "Reason", hideBelow: "md", cell: (n) => n.reason },
          { id: "sent", header: "Sent", hideBelow: "md", nowrap: true, cell: (n) => formatDisplayDateTime(n.reportedAt) },
          { id: "status", header: "Status", card: "badges", cell: (n) => <NoticeStatus status={n.status} /> },
        ]}
      />
    </CollectionTemplate>
  );
}
