"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Paperclip } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { formatDisplayDate } from "@/src/lib/format";
import { DecisionForm } from "@/src/modules/governance/components/decision-forms";
import { loadHomeDecision, type HomeDecisionResult } from "@/src/core/dashboard/home-decision";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import { PersonAvatar } from "@/src/core/dashboard/person-avatar";
import { ProbationDecisionForm } from "@/src/modules/hr/components/probation-decision-form";
import { DecideForm } from "@/src/modules/hr/components/change-request-queue";
import { ChangeLines } from "@/src/modules/hr/components/my-details-changes";
import { OwnTaskActions } from "@/src/modules/hr/components/own-task-actions";
import { lifecycleTaskText } from "@/src/modules/hr/lib/lifecycle-task-text";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { ContractEndChoices } from "@/src/core/dashboard/contract-end-choices";

/**
 * Home's side panel: read one leave request, probation ending, contract
 * ending, personal details change or joining/leaving task and act on it
 * without leaving Home. The item stays on Home until the decision is saved; then the
 * page refreshes and it goes because the record no longer needs anyone.
 * When the panel cannot decide it (an older engine, a step that is not
 * yours any more), it says so and links to the full page.
 */
export function HomeDecisionPanel({
  action,
  open,
  onOpenChange,
}: {
  action: NeedsYouAction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<{ id: string; result: HomeDecisionResult } | null>(null);
  const [, startRefresh] = useTransition();
  const id = action?.id ?? null;
  const employeeId = action?.employeeId;

  useEffect(() => {
    if (!open || !id || loaded?.id === id) return;
    let live = true;
    loadHomeDecision(id, employeeId).then(
      (result) => live && setLoaded({ id, result }),
      () => live && setLoaded({ id, result: { kind: "page" } }),
    );
    return () => {
      live = false;
    };
  }, [open, id, employeeId, loaded?.id]);

  const result = loaded && loaded.id === id ? loaded.result : null;
  const decided = () => {
    onOpenChange(false);
    setLoaded(null);
    startRefresh(() => router.refresh());
  };

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={action?.shortTitle ?? action?.title ?? "Decision"}
      description={action ? <span data-testid="home-decision-reason">{action.reason}</span> : undefined}
      leading={
        action?.personName ? (
          <PersonAvatar name={action.personName} photoUrl={action.photoUrl} employeeId={action.employeeId} />
        ) : undefined
      }
      footer={
        action ? (
          <Link
            href={result && result.kind !== "page" ? result.href : action.href}
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            Open the full page
            <ArrowUpRight aria-hidden />
          </Link>
        ) : undefined
      }
    >
      <div data-testid="home-decision-panel" className="space-y-5">
        {!result ? (
          <PanelSkeleton />
        ) : result.kind === "page" ? (
          <p className="text-sm text-muted-foreground">
            This one can&apos;t be decided here. Open the full page to see why and what to do.
          </p>
        ) : result.kind === "change" ? (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Who">
                {result.row.employee.name}
                {result.row.employee.number ? (
                  <span className="block text-xs text-muted-foreground">#{result.row.employee.number}</span>
                ) : null}
              </Fact>
              <Fact label="Asked">{formatDisplayDate(result.row.createdAt.slice(0, 10))}</Fact>
            </dl>
            <div className="rounded-lg border border-border p-3" data-testid="home-change-lines">
              <p className="mb-2 text-xs font-medium text-muted-foreground">What changes if you approve</p>
              <ChangeLines row={result.row} />
            </div>
            {result.row.note ? (
              <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
                <p className="text-xs font-medium text-muted-foreground">From {result.row.employee.name}</p>
                <p className="mt-1 whitespace-pre-line">{result.row.note}</p>
              </div>
            ) : null}
            <WhoDidWhat steps={result.row.people} />
            <DecideForm
              row={result.row}
              viewerUserId={result.viewerUserId}
              viewerEmployeeId={result.viewerEmployeeId}
              now={new Date().toISOString()}
              onDone={decided}
            />
          </>
        ) : result.kind === "task" ? (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Task">{result.task.label}</Fact>
              <Fact label={result.task.kind === "onboarding" ? "Joining" : "Leaving"}>
                {result.task.employeeName ?? "You"}
                {result.task.date ? (
                  <span className="block text-xs text-muted-foreground">
                    {result.task.kind === "onboarding" ? "Starts" : "Last day"} {formatDisplayDate(result.task.date)}
                  </span>
                ) : null}
              </Fact>
              {result.task.dueAt ? <Fact label="Due">{formatDisplayDate(result.task.dueAt.slice(0, 10))}</Fact> : null}
            </dl>
            <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm" data-testid="home-task-text">
              {result.task.instructions ? <p className="mb-2 whitespace-pre-line">{result.task.instructions}</p> : null}
              <p>{lifecycleTaskText(result.task)}</p>
              {result.task.note ? <p className="mt-2 text-muted-foreground">Reason: {result.task.note}</p> : null}
            </div>
            {result.task.link ? (
              <Link
                href={result.task.link.href}
                className={buttonVariants({ variant: result.task.canFinish ? "outline" : "default", size: "sm" })}
              >
                {result.task.link.label}
                <ArrowUpRight aria-hidden />
              </Link>
            ) : null}
            <OwnTaskActions
              kind={result.task.kind}
              taskId={result.task.id}
              canFinish={result.task.canFinish}
              canReport={result.task.canReport}
              canCheck={result.task.state === "CHECK"}
              onDone={decided}
            />
          </>
        ) : result.kind === "contract" ? (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Who">
                {result.contract.employeeName} <span className="text-muted-foreground">#{result.contract.employeeNumber}</span>
                <span className="block text-xs text-muted-foreground">{result.contract.jobTitle}</span>
              </Fact>
              <Fact label={result.contract.endDate < result.today ? "Ended" : "Ends"}>
                {formatDisplayDate(result.contract.endDate)}
                <span className="block text-xs text-muted-foreground">{daysAway(result.contract.endDate, result.today)}</span>
              </Fact>
              <Fact label="Started">{formatDisplayDate(result.contract.startDate)}</Fact>
            </dl>
            <ContractEndChoices result={result} onDone={decided} />
          </>
        ) : result.kind === "probation" ? (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Who">
                {result.contract.employeeName}
                <span className="block text-xs text-muted-foreground">{result.positionTitle}</span>
              </Fact>
              <Fact label={result.probationEndDate < result.today ? "Probation ended" : "Probation ends"}>
                {formatDisplayDate(result.probationEndDate)}
              </Fact>
              <Fact label="Contract">
                {formatDisplayDate(result.contract.startDate)}
                {result.contract.endDate ? ` to ${formatDisplayDate(result.contract.endDate)}` : " onwards"}
              </Fact>
            </dl>
            <p className="text-xs text-muted-foreground">
              Probation reviews and the plan are on the full page.
            </p>
            <ProbationDecisionForm
              variant="panel"
              contract={result.contract}
              probationText=""
              canUseRegistry={result.canUseRegistry}
              today={result.today}
              onDone={decided}
            />
          </>
        ) : (
          <>
            <dl className="nx-decision-facts">
              <Fact label="Who">
                {result.employeeName}
                {result.positionTitle ? (
                  <span className="block text-xs text-muted-foreground">{result.positionTitle}</span>
                ) : null}
              </Fact>
              <Fact label="Leave">{result.leaveTypeName}</Fact>
              <Fact label="Dates">
                {formatDisplayDate(result.startDate)}
                {result.endDate !== result.startDate ? ` to ${formatDisplayDate(result.endDate)}` : ""}
              </Fact>
              <Fact label="Asked for">
                {result.requestedQuantity} {result.unitLabel ?? "days"}
              </Fact>
              {result.availableAfterApprove !== null ? (
                <Fact label="Left if approved">
                  {result.availableAfterApprove} {result.unitLabel ?? "days"}
                </Fact>
              ) : null}
              {result.attachmentCount > 0 ? (
                <Fact label="Documents">
                  <span className="inline-flex items-center gap-1">
                    <Paperclip className="size-3.5" aria-hidden />
                    {result.attachmentCount} attached (open the full page to read them)
                  </span>
                </Fact>
              ) : null}
            </dl>
            {result.shortNoticeReason ? (
              <div className="rounded-lg border border-warning/30 bg-warning-bg p-3 text-sm text-warning-ink" data-testid="home-decision-short-notice">
                <p className="text-xs font-medium">
                  Short notice: {result.shortNoticeDaysGiven ?? 0} day{result.shortNoticeDaysGiven === 1 ? "" : "s"} given
                </p>
                <p className="mt-1 whitespace-pre-line">{result.shortNoticeReason}</p>
              </div>
            ) : null}
            {result.reason || result.employeeComment ? (
              <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
                <p className="text-xs font-medium text-muted-foreground">From {result.employeeName}</p>
                <p className="mt-1 whitespace-pre-line">{result.employeeComment ?? result.reason}</p>
              </div>
            ) : null}
            <div>
              <p className="mb-3 text-sm font-medium text-heading">Waiting on you: {result.act.stageName}</p>
              <DecisionForm act={result.act} onDecided={decided} />
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}

function daysAway(date: string, today: string): string {
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (days === 0) return "Today";
  if (days > 0) return days === 1 ? "Tomorrow" : `In ${days} days`;
  return days === -1 ? "Yesterday" : `${-days} days ago`;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="nx-decision-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Placeholders the size of what is coming, instead of a spinner. */
function PanelSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {[60, 45, 70, 35].map((width, index) => (
        <Skeleton key={index} className="h-4" style={{ width: `${width}%` }} />
      ))}
      <Skeleton className="mt-4 h-24 w-full" />
    </div>
  );
}
