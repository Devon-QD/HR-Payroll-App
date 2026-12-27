import Link from "next/link";
import { ChevronRight, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { payRunStatusBadgeVariant } from "@/src/config/ui-colors";
import type { PayRunListItem } from "@/src/modules/payroll/data/get-pay-runs";
import type { PayRunWorkspaceChrome } from "@/src/modules/payroll/data/get-pay-run-workspace-chrome";
import { payRunPayeeGroupLabel } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { payRunStatusLabel } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import type { PayRunNextStep } from "@/src/modules/payroll/lib/pay-run-next-step";
import type { PayRunMonth } from "@/src/modules/payroll/lib/pay-runs-by-month";

import { DeletedPayRunToast } from "./deleted-pay-run-toast";
import { PastPayMonths } from "./past-pay-months";
import { PayRunNextStepCard } from "./pay-run-next-step-card";
import { PayRunProgress } from "./pay-run-overview-visuals";
import { PayrollHubHeaderActions } from "./payroll-section-chrome";

export type OpenPayRun = {
  run: PayRunListItem;
  chrome: PayRunWorkspaceChrome;
  next: PayRunNextStep;
  /** Kinds of problem to look at; undefined when the list could not be read. */
  toCheck?: number;
};

const KIND = { REGULAR: null, CORRECTION: "Correction", OFF_CYCLE: "Off-cycle" } as const;

/** "Employees · Correction · 13 people". */
function runMeta(run: PayRunListItem): string {
  return [
    run.payeeGroupLabel ?? payRunPayeeGroupLabel(run.payeeGroup),
    KIND[run.runKind],
    `${run.employeeCount} ${run.employeeCount === 1 ? "person" : "people"}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function OpenRunCard({ item }: { item: OpenPayRun }) {
  const { run, chrome, next, toCheck } = item;
  const href = `/payroll/runs/${run.id}`;
  return (
    <PayRunNextStepCard
      next={next}
      header={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-base font-semibold text-heading">{run.period.name}</h2>
          <Badge variant={payRunStatusBadgeVariant(run.status)}>{payRunStatusLabel(run.status)}</Badge>
          <span className="min-w-0 flex-1 text-sm text-muted-foreground">{runMeta(run)} · {run.runNumber}</span>
          {next.kind === "problems" ? (
            <Link href={href} className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline">Open the run</Link>
          ) : null}
        </div>
      }
      actions={
        <Button nativeButton={false} render={<Link href={next.kind === "problems" ? `${href}#problems` : href} />}>
          {next.kind === "problems" ? (toCheck === 1 ? "Look at it" : "Look at them") : "Open the run"}
        </Button>
      }
      progress={
        <PayRunProgress
          plain
          status={chrome.status}
          createdAt={chrome.createdAt}
          approvedAt={chrome.approvedAt}
          postedAt={chrome.postedAt}
          people={chrome.people}
          pay={chrome.pay}
          toCheck={toCheck}
        />
      }
    />
  );
}

/** The month being paid first, with its next step; then one line per past month. */
export function PayRunsDirectory({
  now,
  later,
  months,
  cleanMonths = 0,
  problemSummaries = {},
  canManage,
  deletedRunNumber = null,
}: {
  now: OpenPayRun[];
  /** Other open runs, so a forgotten draft is still seen. */
  later: PayRunListItem[];
  months: PayRunMonth<PayRunListItem>[];
  /** Finished months in a row with no correction run; 0 to say nothing. */
  cleanMonths?: number;
  /** "1 to fix, 2 to check" for the runs in `later`. */
  problemSummaries?: Record<string, string>;
  canManage: boolean;
  deletedRunNumber?: string | null;
}) {
  const newPeriod = (
    <Button nativeButton={false} variant={now.length > 0 ? "outline" : "default"} render={<Link href="/payroll/runs/new" />}>
      <Plus />
      New period
    </Button>
  );
  const empty = now.length === 0 && later.length === 0 && months.length === 0;
  return (
    <>
      <DeletedPayRunToast deletedRunNumber={deletedRunNumber} />
      {canManage ? <PayrollHubHeaderActions>{newPeriod}</PayrollHubHeaderActions> : null}

      {empty ? (
        <HubEmptyState
          message={canManage ? "No pay runs yet. Start one with New period: a monthly run for employees or board members." : "No pay runs yet."}
          action={canManage ? newPeriod : undefined}
        />
      ) : null}

      {now.map((item) => <OpenRunCard key={item.run.id} item={item} />)}
      {now.length === 0 && !empty ? (
        <p className="rounded-xl border border-border bg-card px-4 py-4 text-sm text-muted-foreground sm:px-5" data-testid="no-open-pay-run">
          No pay run is open.{canManage ? " Start the next month with New period." : ""}
        </p>
      ) : null}

      {later.length > 0 ? (
        <section aria-label="Also open" className="overflow-hidden rounded-xl border border-border bg-card" data-testid="other-open-pay-runs">
          <h2 className="border-b border-border px-4 py-3.5 text-base font-semibold text-heading sm:px-5">Also open</h2>
          <ul role="list" className="divide-y divide-border">
            {later.map((run) => (
              <li key={run.id}>
                <Link href={`/payroll/runs/${run.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 text-sm outline-none hover:bg-muted/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{run.period.name}</span>{" "}
                    <span className="text-muted-foreground">{runMeta(run)}</span>
                    {problemSummaries[run.id] ? <span className="block text-xs text-warning-ink" data-testid="pay-run-problem-summary">{problemSummaries[run.id]}</span> : null}
                  </span>
                  <Badge variant={payRunStatusBadgeVariant(run.status)}>{payRunStatusLabel(run.status)}</Badge>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {months.length > 0 ? <PastPayMonths months={months} cleanMonths={cleanMonths} /> : null}
    </>
  );
}
