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

/**
 * Home's side panel: read one leave request and sign your step without
 * leaving Home. The item stays on Home until the decision is saved; then the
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
          <PersonAvatar name={action.personName} photoUrl={action.photoUrl} />
        ) : undefined
      }
      footer={
        action ? (
          <Link href={action.href} className={buttonVariants({ variant: "ghost", size: "sm" })}>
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
