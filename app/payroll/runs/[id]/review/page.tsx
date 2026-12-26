import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { CalmCard } from "@/src/components/record/detail";
import { PayRunApproveForm } from "@/src/modules/payroll/components/pay-run-approve-form";
import { PayRunChanges } from "@/src/modules/payroll/components/pay-run-changes";
import { PayRunJobNotice } from "@/src/modules/payroll/components/pay-run-job-notice";
import { PayRunProblems } from "@/src/modules/payroll/components/pay-run-problems";
import { PayRunTotals } from "@/src/modules/payroll/components/pay-run-totals";
import { getPayRunOverview } from "@/src/modules/payroll/data/get-pay-run-overview";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { whoDoesWhat } from "@/src/modules/payroll/lib/pay-run-moves";

export const metadata: Metadata = { title: "Review pay run" };
export const dynamic = "force-dynamic";

/** For the person approving: everything to look at on one page, then the decision. */
export default async function PayRunReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, capabilities] = await Promise.all([params, requirePayrollViewAccess()]);
  const overview = await getPayRunOverview(id, capabilities);
  if (!overview) notFound();
  const { run, chrome, moves, approval, backgroundJob, problems, changeRows, previous } = overview;
  if (run.status !== "DRAFT") redirect(`/payroll/runs/${run.id}`);

  const preparedBy = chrome.people.find((step) => step.action === "Created")?.name;
  return (
    <div className="grid gap-4" data-testid="pay-run-review">
      <div>
        <h2 className="text-lg font-semibold text-heading">Review {run.period.name} before approving</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {preparedBy ? `${preparedBy} prepared it. ` : ""}Look at the totals, who changed and anything to check, then decide at the bottom.
        </p>
      </div>
      <PayRunJobNotice job={backgroundJob} />
      <PayRunTotals run={run} previous={previous} />
      {run.runKind === "REGULAR" || changeRows.length > 0 ? (
        <PayRunChanges
          rows={changeRows}
          compared={run.runKind === "REGULAR"}
          since={run.netChanges.since}
          month={run.period.name}
          total={run.employeeCount}
          paysheetHref={`/payroll/runs/${run.id}/paysheet`}
          currency={run.currency}
        />
      ) : null}
      <PayRunProblems problems={problems} />
      <CalmCard title="Your decision">
        {moves.approve.allowed ? (
          <PayRunApproveForm payRunId={run.id} toExplain={run.varianceFlags.length} preparedBy={preparedBy ?? null} />
        ) : (
          <p className="text-sm">{moves.approve.reason && approval ? whoDoesWhat(run.status, moves, approval) : "You can look at this run, but you are not set up to approve it."}</p>
        )}
      </CalmCard>
    </div>
  );
}
