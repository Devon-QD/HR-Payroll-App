import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PayRunChanges, changesTitle } from "@/src/modules/payroll/components/pay-run-changes";
import { PayRunDetailView } from "@/src/modules/payroll/components/pay-run-detail";
import { PayRunJobNotice } from "@/src/modules/payroll/components/pay-run-job-notice";
import { PayRunProgress } from "@/src/modules/payroll/components/pay-run-overview-visuals";
import { PayRunProblems } from "@/src/modules/payroll/components/pay-run-problems";
import { PayRunTotals } from "@/src/modules/payroll/components/pay-run-totals";
import { getPayRunOverview } from "@/src/modules/payroll/data/get-pay-run-overview";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { approverNames } from "@/src/modules/payroll/lib/pay-run-moves";
import { groupsToCheck } from "@/src/modules/payroll/lib/pay-run-next-step";
import { RegistryReferencesCard } from "@/src/modules/registry/components/registry-references-card";

export const metadata: Metadata = {
  title: "Pay run",
};

export const dynamic = "force-dynamic";

export default async function PayRunPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, capabilities] = await Promise.all([params, requirePayrollViewAccess()]);
  const overview = await getPayRunOverview(id, capabilities);
  if (!overview) notFound();
  const { run, chrome, paymentSummary, pendingExpenseCount, remittanceComplete, canManage, backgroundJob, moves, approval, leftOut, problems, problemGroups, open, changeRows, previous } = overview;

  return (
    <PayRunDetailView
      leftOut={leftOut}
      jobNotice={<PayRunJobNotice job={backgroundJob} />}
      problemGroups={problemGroups}
      progress={
        <PayRunProgress
          plain
          status={chrome.status}
          createdAt={chrome.createdAt}
          approvedAt={chrome.approvedAt}
          postedAt={chrome.postedAt}
          people={chrome.people}
          pay={chrome.pay}
          toCheck={groupsToCheck(problemGroups).length}
          approvers={approverNames(approval?.names ?? [])}
        />
      }
      problems={<PayRunProblems problems={problems} />}
      totals={<PayRunTotals plain run={run} previous={previous} />}
      changes={
        // Correction and off-cycle runs have nothing to compare with, but still list what was added.
        open && (run.runKind === "REGULAR" || changeRows.length > 0) ? (
          <PayRunChanges
            plain
            rows={changeRows}
            compared={run.runKind === "REGULAR"}
            since={run.netChanges.since}
            month={run.period.name}
            total={run.employeeCount}
            paysheetHref={`/payroll/runs/${run.id}/paysheet`}
            currency={run.currency}
          />
        ) : null
      }
      changesHint={{
        title: changesTitle(run.runKind === "REGULAR", run.netChanges.since),
        text: changeRows.length === 0 ? "Nobody" : `${changeRows.length} ${changeRows.length === 1 ? "person" : "people"}`,
        // Someone has to explain these when approving, so they are not hidden.
        open: changeRows.some((row) => row.needsNote),
      }}
      people={chrome.people}
      run={run}
      canManage={canManage}
      moves={moves}
      approval={approval}
      paymentSummary={paymentSummary}
      pay={chrome.pay}
      remittanceComplete={remittanceComplete}
      pendingExpenseCount={pendingExpenseCount}
      references={
        <RegistryReferencesCard
          target={{ type: "PAY_RUN", id: run.id, label: `${run.period.name} · ${run.runNumber}` }}
          returnTo={`/payroll/runs/${run.id}`}
          collapsed
        />
      }
    />
  );
}
