import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowRightLeft, Route } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { ImpactList } from "@/src/modules/hr/components/impact-list";
import { JobChangeDecision } from "@/src/modules/hr/components/job-change-decision";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getJobChange } from "@/src/modules/hr/data/get-job-changes";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Job change" };
export const dynamic = "force-dynamic";

export default async function JobChangePage({ params }: { params: Promise<{ id: string; changeId: string }> }) {
  const viewer = await requirePeopleManageAccess();
  const { id, changeId } = await params;
  await redirectBoardMemberRecord(id);
  const organizationId = await requireSessionOrganizationId();
  const [chrome, view] = await Promise.all([getEmployeeEntityChrome(id), getJobChange(organizationId, id, changeId, viewer)]);
  if (!chrome || !view) notFound();
  const open = view.status === "PROPOSED";
  return (
    <EmployeeSectionChrome chrome={chrome} current="profile" section="Job change">
      <CalmCard icon={ArrowRightLeft} title={view.kind} meta={<Badge variant={view.problem ? "destructive" : open ? "warning" : "secondary"} data-testid="job-change-status">{view.statusText}</Badge>}>
        <div className="space-y-4">
          {view.problem ? <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{view.problem}</p> : null}
          <DetailList>
            <DetailItem label="From" value={view.was} />
            <DetailItem label={view.placement === "BESIDE" ? "Also holds" : "To"} value={view.place} />
            <DetailItem label={view.placement === "BESIDE" ? "Days" : "Takes effect on"} value={view.to ? `${formatDisplayDate(view.from)} to ${formatDisplayDate(view.to)}` : formatDisplayDate(view.from)} />
            {view.line ? <DetailItem label="Answers to" value={view.line} /> : null}
            {view.referenceNumber ? <DetailItem label="Reference" value={view.referenceNumber} /> : null}
            <DetailItem label="Reason" value={view.reason} />
            {view.notes ? <DetailItem label="Notes" value={view.notes} /> : null}
            {view.decisionNote ? <DetailItem label="Note with the decision" value={view.decisionNote} /> : null}
            {view.cancelReason ? <DetailItem label="Why it was cancelled" value={view.cancelReason} /> : null}
          </DetailList>
          <WhoDidWhat steps={view.did} waiting={view.waiting} />
          {view.cannotDecide ? <p className="text-sm text-muted-foreground">{view.cannotDecide}</p> : null}
          <JobChangeDecision key={view.seen} id={view.id} seen={view.seen} canDecide={open && !view.cannotDecide} canCancel={view.canCancel} canEnd={view.canEnd} alone={view.alone} from={view.from} to={view.to} />
        </div>
      </CalmCard>
      {view.impact.length ? (
        <CalmCard icon={Route} title={view.impactThen ? "What it was said to do when it was approved" : "What it would do"}>
          <ImpactList rows={view.impact} />
        </CalmCard>
      ) : null}
    </EmployeeSectionChrome>
  );
}
