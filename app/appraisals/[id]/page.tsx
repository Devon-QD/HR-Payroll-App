import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClipboardCheck, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { AppraisalBandBadge, AppraisalStageBadge } from "@/src/modules/appraisals/components/appraisal-badges";
import { AppraisalWorkspace } from "@/src/modules/appraisals/components/appraisal-workspace";
import { getAppraisalDetail } from "@/src/modules/appraisals/data/get-appraisals";
import { kindName } from "@/src/modules/appraisals/lib/appraisal-governed";
import { RequestProgress } from "@/src/modules/governance/components/request-progress";
import { progressOf } from "@/src/modules/governance/lib/progress";
import { GovernedRequestSection } from "@/src/modules/governance/components/governed-request-section";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Appraisal" };
export const dynamic = "force-dynamic";

export default async function AppraisalPage({ params }: { params: Promise<{ id: string }> }) {
  const capabilities = await requireAuthenticatedCapabilities();
  const { id } = await params;
  const detail = await getAppraisalDetail(id, capabilities);
  // Confidential: anyone outside the appraisal gets "not found", not "forbidden".
  if (!detail) notFound();

  const facts = [
    { label: "Employee", value: `${detail.employee.name} (${detail.employee.number})` },
    { label: "Position", value: detail.employee.position ?? "—" },
    { label: "Supervisor", value: detail.supervisor?.name ?? "Not set: HR must choose one" },
    ...(detail.kind ? [{ label: "Kind", value: kindName(detail.kind) ?? detail.kind }] : []),
    { label: "Period", value: `${formatDisplayDate(detail.periodStart)} – ${formatDisplayDate(detail.periodEnd)}` },
    ...(detail.selfDueDate ? [{ label: "Self-rating due", value: formatDisplayDate(detail.selfDueDate) }] : []),
    ...(detail.supervisorDueDate ? [{ label: "Supervisor rating due", value: formatDisplayDate(detail.supervisorDueDate) }] : []),
    ...(detail.overall ? [{ label: "Overall", value: <AppraisalBandBadge overall={detail.overall} /> }] : []),
  ];

  return (
    <>
      <BreadcrumbRecordName href={`/appraisals/${detail.id}`} name={detail.employee.name} />
      <PageShell size="lg">
        <PageHeader
          title={detail.title}
          section="Appraisal"
          description={detail.waitingOn}
          icon={ClipboardCheck}
          status={<AppraisalStageBadge stage={detail.stage} />}
          facts={facts}
          actions={
            detail.stage === "APPROVED" ? (
              <Button nativeButton={false} variant="outline" render={<Link href={`/appraisals/${detail.id}/print`} target="_blank" />} data-testid="appraisal-print-link">
                <Printer />
                Printable copy
              </Button>
            ) : null
          }
        />
        {detail.governed && detail.roles.includes("employee") ? <RequestProgress progress={progressOf(detail.governed.workflow, { finished: "Finished" })} submittedAt={null} /> : null}
        <AppraisalWorkspace detail={detail} />
        {detail.governed ? <GovernedRequestSection workflow={detail.governed.workflow} people={detail.governed.people} title="Workflow" /> : null}
        {detail.governed?.appeal.list.map((a) => (a.workflow ? <GovernedRequestSection key={a.id} workflow={a.workflow} people={detail.governed!.people} title="Appeal workflow" /> : null))}
      </PageShell>
    </>
  );
}
