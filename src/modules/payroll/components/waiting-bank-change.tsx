import Link from "next/link";
import { Clock } from "lucide-react";

import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { WithdrawEnteredForm } from "@/src/modules/hr/components/change-request-queue";
import { ChangeLines } from "@/src/modules/hr/components/my-details-changes";
import type { ChangeRequestRow } from "@/src/modules/hr/data/get-employee-change-requests";

/** Pay setup page: a bank change that isn't in use yet, and whose turn it is. */
export function WaitingBankChange({ row, viewerUserId, canDecide }: {
  row: ChangeRequestRow & { employeeHasSignIn: boolean };
  viewerUserId: string;
  canDecide: boolean;
}) {
  const mine = row.enteredByPayroll && row.requestedByUserId === viewerUserId;
  return (
    <section className="mb-6 flex flex-wrap items-start justify-between gap-4 rounded-lg border bg-muted/20 p-4" data-testid="waiting-bank-change">
      <div className="min-w-0 space-y-1">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Clock className="size-4 text-muted-foreground" aria-hidden />
          Bank change waiting for approval
        </h2>
        <p className="text-sm text-muted-foreground">
          {mine
            ? "Another payroll person has to approve what you entered."
            : row.enteredByPayroll
              ? "Entered by payroll. Somebody else has to approve it."
              : "The employee asked for this."}{" "}
          Pay goes to the accounts below until then.
          {row.enteredByPayroll && !row.employeeHasSignIn ? " They have no sign-in here, so tell them yourself." : ""}
        </p>
        <WhoDidWhat steps={row.people} />
        <ChangeLines row={row} />
      </div>
      {mine ? (
        <WithdrawEnteredForm requestId={row.id} />
      ) : canDecide ? (
        <Link href="/payroll/bank-changes" className="text-sm font-medium text-primary hover:underline">
          Open Bank changes
        </Link>
      ) : null}
    </section>
  );
}
