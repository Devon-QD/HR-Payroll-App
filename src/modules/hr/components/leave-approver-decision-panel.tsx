import { Scale } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { LeaveOverlapPanel } from "@/src/modules/hr/components/leave-overlap-panel";
import type { LeaveOverlap } from "@/src/modules/hr/lib/leave-overlap";
import type { LeaveApproverBalanceContext } from "@/src/modules/hr/data/get-leave-calendar";
import type { LeaveRequestDetail } from "@/src/modules/hr/data/get-leave-requests";

/**
 * Approver-only context: department overlap + balance forecast.
 * Kept dense so it supports the decision CTA without competing with the summary.
 */
export function LeaveApproverDecisionPanel({
  request,
  overlap,
  mayOpenLeave = false,
  balance,
  staffingChange,
  embedded = false,
}: {
  request: LeaveRequestDetail;
  overlap: LeaveOverlap | null;
  /** Leave managers may open the other requests. */
  mayOpenLeave?: boolean;
  balance: LeaveApproverBalanceContext | null;
  staffingChange?: string | null;
  /** Sit inside What’s next instead of a second card. */
  embedded?: boolean;
}) {
  // Who's Out is a band action, document status is in the Request card and
  // the year's entitlement / remaining balance are quick facts.
  const scoped = Boolean(balance?.scopedToContractYear);
  const recording = request.leaveTypeCategory.toUpperCase() === "SICK";
  const body = (
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-6">
        <LeaveOverlapPanel overlap={overlap} note={staffingChange} mayOpen={mayOpenLeave} />

        <div>
          <div className="mb-2 flex items-center gap-1.5">
            <Scale className="size-3.5 text-muted-foreground" aria-hidden />
            <p className="text-xs font-semibold text-muted-foreground">
              Balance forecast
            </p>
          </div>
          {balance ? (
            <dl className="space-y-1.5 text-sm">
              {!scoped && balance.rolledOverFromPriorYears ? (
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-xs text-muted-foreground">
                    Rolled over (earlier years)
                  </dt>
                  <dd className="tabular-nums font-medium">
                    {balance.rolledOverFromPriorYears} {balance.unitLabel}
                  </dd>
                </div>
              ) : null}
              {!scoped ? (
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-xs text-muted-foreground">Available now</dt>
                  <dd className="tabular-nums font-medium">
                    {balance.availableBalance} {balance.unitLabel}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-xs text-muted-foreground">
                  Requested (reserved)
                </dt>
                <dd className="tabular-nums font-medium">
                  {balance.requestedQuantity} {balance.unitLabel}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 border-t border-border/60 pt-1.5">
                <dt className="text-xs font-medium text-foreground">
                  {recording ? "After recording" : "After approval"}
                </dt>
                <dd className="font-semibold tabular-nums">
                  {balance.availableAfterApprove}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    {balance.unitLabel}
                  </span>
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-xs text-muted-foreground">After reject</dt>
                <dd className="tabular-nums text-muted-foreground">
                  {balance.availableAfterReject} {balance.unitLabel}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              This leave has no balance, so no days are taken from one.
            </p>
          )}
        </div>
      </div>
  );

  if (embedded) {
    return (
      <div className="mt-4 border-t border-border pt-4" id="leave-approver-context">
        {body}
      </div>
    );
  }

  return (
    <CalmCard icon={Scale} title="Approver context" id="leave-approver-context">
      {body}
    </CalmCard>
  );
}
