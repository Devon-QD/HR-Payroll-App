import Link from "next/link";
import { CalendarRange, Scale } from "lucide-react";

import { PageSection } from "@/src/components/layout/page-section";
import { SectionHeading } from "@/src/components/ui/section-heading";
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
}: {
  request: LeaveRequestDetail;
  overlapHints: OverlapHint[];
  balance: LeaveApproverBalanceContext | null;
}) {
  const calendarHref = `/people/leave/calendar?view=week&anchor=${request.startDate}`;
  const docsLine = request.documentRequired
    ? request.documentSatisfied
      ? [
          "Docs satisfied",
          request.hasDigitalAttachment ? "uploaded" : null,
          request.physicalDocumentReceived ? "physical received" : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : "Supporting documentation still outstanding"
    : null;

  return (
    <PageSection
      aria-labelledby="leave-approver-context-heading"
      className="space-y-3 border-t border-border/60 pt-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <SectionHeading id="leave-approver-context-heading">
          Approver context
        </SectionHeading>
        <Link
          href={calendarHref}
          className={cn(
            "text-xs font-medium underline-offset-2 hover:underline",
            UI_MOTION.interactive,
          )}
        >
          Open Who’s Out
        </Link>
      </div>

      {docsLine ? (
        <p
          className={cn(
            "text-xs",
            request.documentRequired && !request.documentSatisfied
              ? "font-medium text-foreground"
              : "text-muted-foreground",
          )}
        >
          {docsLine}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 sm:gap-6">
        <div>
          <div className="mb-2 flex items-center gap-1.5">
            <CalendarRange className="size-3.5 text-primary" aria-hidden />
            <p className="text-xs font-semibold uppercase tracking-wide">
              Department overlap
            </p>
          </div>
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
            <Scale className="size-3.5 text-primary" aria-hidden />
            <p className="text-xs font-semibold uppercase tracking-wide">
              Balance forecast
            </p>
          </div>
          {balance ? (
            <dl className="space-y-1.5 text-sm">
              <p className="text-xs text-muted-foreground">
                {balance.leaveTypeName}
                {balance.scopedToContractYear && balance.yearPeriodLabel
                  ? ` · Year ${balance.yearIndex ?? "—"} (${balance.yearPeriodLabel})`
                  : null}
              </p>
              {balance.scopedToContractYear && balance.yearEntitlement ? (
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-xs text-muted-foreground">
                    This year’s entitlement
                  </dt>
                  <dd className="tabular-nums font-medium">
                    {balance.yearEntitlement} {balance.unitLabel}
                  </dd>
                </div>
              ) : null}
              {balance.rolledOverFromPriorYears ? (
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-xs text-muted-foreground">
                    Rolled over (earlier years)
                  </dt>
                  <dd className="tabular-nums font-medium">
                    {balance.rolledOverFromPriorYears} {balance.unitLabel}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-xs text-muted-foreground">
                  {balance.scopedToContractYear
                    ? "Remaining this year"
                    : "Available now"}
                </dt>
                <dd className="tabular-nums font-medium">
                  {balance.availableBalance} {balance.unitLabel}
                </dd>
              </div>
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
                  After approve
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
              No leave balance linked — unpaid or non-balance leave.
            </p>
          )}
        </div>
      </div>
    </PageSection>
  );
}
