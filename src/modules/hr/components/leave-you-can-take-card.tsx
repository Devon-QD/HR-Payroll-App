import Link from "next/link";
import { CalendarCheck, Hourglass, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDisplayDate } from "@/src/lib/format";
import type { LeaveYouCanTake } from "@/src/modules/hr/data/get-leave-you-can-take";

function days(value: number): string {
  const text = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return `${text} day${value === 1 ? "" : "s"}`;
}

/**
 * "Leave you can take": for each leave type, either how many days can be
 * applied for now, or the date applications open (waiting period) with a
 * countdown. Shown on My Leave and the employee's profile.
 */
export function LeaveYouCanTakeCard({
  data,
  requestHref,
  forSomeoneElse = false,
}: {
  data: LeaveYouCanTake;
  /** Where "Request leave" goes; null hides the button. */
  requestHref: string | null;
  /** Worded for HR or a manager looking at someone else. */
  forSomeoneElse?: boolean;
}) {
  if (data.items.length === 0) return null;
  const anyOpen = data.items.some((item) => item.opensOn == null && item.canApplyFor > 0);

  return (
    <section className="rounded-xl border border-border bg-card p-4" data-testid="leave-you-can-take">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[0.9375rem] font-semibold text-heading">
          {forSomeoneElse ? "Leave they can take" : "Leave you can take"}
        </h2>
        {requestHref && anyOpen ? (
          <Button nativeButton={false} size="sm" render={<Link href={requestHref} />}>
            <Plus />
            Request leave
          </Button>
        ) : null}
      </div>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {data.items.map((item) => {
          const waiting = item.opensOn != null;
          return (
            <li
              key={item.leaveTypeId}
              className={cn(
                "flex items-start gap-3 rounded-lg border px-3 py-2.5",
                waiting ? "border-border bg-muted/40" : "border-success/30 bg-success/8",
              )}
              data-testid="leave-you-can-take-item"
            >
              {waiting ? (
                <Hourglass className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              ) : (
                <CalendarCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              )}
              <div className="min-w-0 text-sm">
                <p className="font-medium text-heading">{item.leaveTypeName}</p>
                {waiting ? (
                  <p className="text-muted-foreground">
                    Can be applied for from {formatDisplayDate(item.opensOn)}
                    {item.daysUntilOpen != null ? ` · in ${days(item.daysUntilOpen)}` : ""}
                  </p>
                ) : item.canApplyFor > 0 ? (
                  <p>
                    <span className="font-semibold tabular-nums text-success">{days(item.canApplyFor)}</span>{" "}
                    <span className="text-muted-foreground">
                      {forSomeoneElse ? "they can apply for now" : "you can apply for now"}
                      {item.limitedByVacation ? " (limited by vacation left)" : ""}
                    </span>
                  </p>
                ) : (
                  <p className="text-muted-foreground">None left to apply for this year</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {data.personalTakesFromVacation ? (
        <p className="mt-2 text-xs text-muted-foreground">Personal leave also comes off vacation leave.</p>
      ) : null}
    </section>
  );
}
