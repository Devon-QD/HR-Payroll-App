import Link from "next/link";
import { CalendarRange, Scale } from "lucide-react";

import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { UI_MOTION } from "@/src/config/ui-typography";
import { cn } from "@/lib/utils";
import type { LeaveApproverBalanceContext } from "@/src/modules/hr/data/get-leave-calendar";
import type { LeaveRequestDetail } from "@/src/modules/hr/data/get-leave-requests";

type OverlapHint = {
  id: string;
  employeeName: string;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  status: string;
};

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

/**
 * Approver-only context: department overlap + balance forecast.
 * Kept dense so it supports the decision CTA without competing with the summary.
 */
export function LeaveApproverDecisionPanel({
  request,
  overlapHints,
  balance,
  staffingChange,
  embedded = false,
}: {
  request: LeaveRequestDetail;
  overlapHints: OverlapHint[];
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
        <div>
          <div className="mb-2 flex items-center gap-1.5">
            <CalendarRange className="size-3.5 text-muted-foreground" aria-hidden />
            <p className="text-xs font-semibold text-muted-foreground">
              Department overlap
            </p>
          </div>
          {staffingChange ? (
            <p className="mb-2 text-sm text-foreground">{staffingChange}</p>
          ) : null}
          {overlapHints.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No other department leave overlaps these dates.
            </p>
          ) : (
            <ul className="divide-y divide-border/70">
              {overlapHints.map((hint) => (
                <li key={hint.id} className="py-2 first:pt-0 last:pb-0">
                  <Link
                    href={`/people/leave/${hint.id}`}
                    className={cn(
                      "text-sm font-medium underline-offset-2 hover:underline",
                      UI_MOTION.interactive,
                    )}
                  >
                    {hint.employeeName}
                  </Link>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {hint.leaveTypeName} · {formatDisplayDate(hint.startDate)}–
                    {formatDisplayDate(hint.endDate)} · {label(hint.status)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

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
