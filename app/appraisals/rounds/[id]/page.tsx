import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarRange } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { AppraisalList } from "@/src/modules/appraisals/components/appraisal-list";
import { CloseRoundButton, EditRoundForm } from "@/src/modules/appraisals/components/round-form";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { getRoundDetail } from "@/src/modules/appraisals/data/get-appraisals";
import { requireAppraisalHr } from "@/src/modules/appraisals/data/require-appraisal-hr";
import { APPRAISAL_STAGES, STAGE_LABEL } from "@/src/modules/appraisals/lib/appraisal-flow";

export const metadata: Metadata = { title: "Appraisal round" };
export const dynamic = "force-dynamic";

export default async function AppraisalRoundPage({ params }: { params: Promise<{ id: string }> }) {
  const { capabilities, organizationId } = await requireAppraisalHr();
  const { id } = await params;
  const round = await getRoundDetail(organizationId, id, capabilities);
  if (!round) notFound();
  const counts = APPRAISAL_STAGES.map((s) => [s, round.appraisals.filter((a) => a.stage === s).length] as const).filter(([, n]) => n > 0);
  return (
    <>
      <BreadcrumbRecordName href={`/appraisals/rounds/${round.id}`} name={round.title} />
      <PageShell size="lg">
        <PageHeader
          title={round.title}
          section="Appraisal round"
          icon={CalendarRange}
          status={<Badge variant={round.status === "OPEN" ? "info" : "secondary"}>{round.status === "OPEN" ? "Open" : round.status === "CLOSED" ? "Closed" : "Cancelled"}</Badge>}
          facts={[
            { label: "Template", value: round.template.name },
            { label: "Period", value: `${formatDisplayDate(round.periodStart)} – ${formatDisplayDate(round.periodEnd)}` },
            { label: "Self-ratings due", value: formatDisplayDate(round.selfDueDate) },
            { label: "Supervisor ratings due", value: formatDisplayDate(round.supervisorDueDate) },
            ...(round.completeByDate ? [{ label: "Signed off by", value: formatDisplayDate(round.completeByDate) }] : []),
            { label: "People", value: String(round.appraisals.length) },
          ]}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {round.status === "OPEN" ? <CloseRoundButton roundId={round.id} /> : null}
              <RemoveRecordButton kind="appraisalRound" id={round.id} name={round.title} size="default" />
            </div>
          }
        />
        <EditRoundForm round={round} />
        {round.withoutSupervisor > 0 ? (
          <p className="rounded-lg bg-warning-bg p-3 text-sm text-warning-ink" data-testid="round-without-supervisor">
            {round.withoutSupervisor} appraisal{round.withoutSupervisor === 1 ? " has" : "s have"} no supervisor (no reporting line). Open each one and use Change supervisor.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {counts.map(([stage, n]) => (
            <Badge key={stage} variant="outline">
              {STAGE_LABEL[stage]}: {n}
            </Badge>
          ))}
        </div>
        <AppraisalList items={round.appraisals} empty="Nobody is in this round." testId="round-appraisals" />
      </PageShell>
    </>
  );
}
