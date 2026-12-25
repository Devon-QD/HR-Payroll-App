"use client";

import { WhoDidWhat } from "@/src/components/app/who-did-what";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import { type ChangeRequestFormState, decideChangeRequest, withdrawEnteredBankChange } from "@/src/modules/hr/actions/employee-change-requests";
import { ChangeLines, STATUS_LABEL } from "@/src/modules/hr/components/my-details-changes";
import type { ChangeRequestRow } from "@/src/modules/hr/data/get-employee-change-requests";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: ChangeRequestFormState = { status: "idle", message: "" };

/** The person who entered a bank change can take it back until it's decided. */
export function WithdrawEnteredForm({ requestId }: { requestId: string }) {
  const [action, pending] = useToastAction(withdrawEnteredBankChange, idle);
  return (
    <form onSubmit={submitKeepingValues(action)}>
      <input type="hidden" name="requestId" value={requestId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        Withdraw
      </Button>
    </form>
  );
}

export function DecideForm({ row, viewerUserId, viewerEmployeeId, now, onDone }: {
  row: ChangeRequestRow;
  viewerUserId: string;
  viewerEmployeeId: string | null;
  now: string;
  /** After a decision is saved, with how it went; e.g. to move Home's side panel on. */
  onDone?: (word: string) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [action, pending] = useToastAction(decideChangeRequest, idle, () => onDone?.(rejecting ? "rejected" : "approved"));

  if (row.enteredByPayroll && row.requestedByUserId === viewerUserId) {
    return (
      <div className="flex flex-col gap-2 sm:items-end">
        <p className="text-xs text-muted-foreground">You entered this, so another payroll person approves it.</p>
        <WithdrawEnteredForm requestId={row.id} />
      </div>
    );
  }
  const own = row.requestedByUserId === viewerUserId || row.employee.id === viewerEmployeeId;
  if (own) return <p className="text-xs text-muted-foreground">Someone else decides changes to your own record.</p>;
  const waiting = row.kind === "BANK" && row.availableFrom && row.availableFrom > now;

  return (
    <form onSubmit={submitKeepingValues(action)} className="flex flex-col gap-2 sm:items-end" data-testid="decide-change-request">
      <input type="hidden" name="requestId" value={row.id} />
      {rejecting ? (
        <Textarea
          name="decisionNote"
          rows={2}
          placeholder="Why it can't be approved (the employee sees this)"
          className="min-w-64"
          aria-label="Reason"
          required
        />
      ) : null}
      <div className="flex gap-2">
        {rejecting ? (
          <>
            <Button type="button" variant="ghost" size="sm" onClick={() => setRejecting(false)}>
              Cancel
            </Button>
            <Button type="submit" name="decision" value="REJECT" variant="outline" size="sm" disabled={pending}>
              Reject
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="outline" size="sm" data-option="2" data-option-pick onClick={() => setRejecting(true)}>
              Reject…
            </Button>
            <Button
              type="submit"
              name="decision"
              value="APPROVE"
              data-option="1"
              size="sm"
              disabled={pending || Boolean(waiting)}
              title={waiting ? `Can be approved from ${formatDisplayDate(row.availableFrom!)}` : undefined}
            >
              {row.kind === "BANK" ? "Approve and apply" : "Approve"}
            </Button>
          </>
        )}
      </div>
      {waiting ? (
        <p className="text-xs text-muted-foreground">Can be approved from {formatDisplayDate(row.availableFrom!)}.</p>
      ) : null}
    </form>
  );
}

export function ChangeRequestQueue({
  kind,
  pending,
  decided,
  viewerUserId,
  viewerEmployeeId,
  now,
  waitingList,
}: {
  kind: "PERSONAL" | "BANK";
  pending: ChangeRequestRow[];
  decided: ChangeRequestRow[];
  viewerUserId: string;
  viewerEmployeeId: string | null;
  now: string;
  /** Shown for the waiting ones instead of a form on each row (People decides them in the side panel). */
  waitingList?: ReactNode;
}) {
  const recordHref = (row: ChangeRequestRow) =>
    kind === "BANK" ? `/people/employees/${row.employee.id}/payroll` : `/people/employees/${row.employee.id}`;
  return (
    <div className="flex flex-col gap-3.5" data-testid={`change-request-queue-${kind.toLowerCase()}`}>
      <CalmCard title={`Waiting (${pending.length})`}>
        {pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing waiting.</p>
        ) : waitingList ? (
          waitingList
        ) : (
          <ul className="flex flex-col divide-y">
            {pending.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-4 py-3" data-testid="change-request-row">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Link href={recordHref(row)} className="font-medium hover:underline">
                      {row.employee.name}
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      #{row.employee.number}
                    </span>
                    {row.enteredByPayroll ? <Badge variant="info">Entered by payroll</Badge> : null}
                  </div>
                  <WhoDidWhat steps={row.people} />
                  <ChangeLines row={row} />
                  {row.note ? <p className="text-sm text-muted-foreground">&ldquo;{row.note}&rdquo;</p> : null}
                </div>
                <DecideForm row={row} viewerUserId={viewerUserId} viewerEmployeeId={viewerEmployeeId} now={now} />
              </li>
            ))}
          </ul>
        )}
      </CalmCard>
      {decided.length > 0 ? (
        <CalmCard title="Recently decided">
          <ul className="flex flex-col divide-y">
            {decided.map((row) => (
              <li key={row.id} className="space-y-1 py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{row.employee.name}</span>
                  <Badge variant={row.status === "APPROVED" ? "success" : "outline"}>{STATUS_LABEL[row.status]}</Badge>
                </div>
                <WhoDidWhat steps={row.people} />
                <ChangeLines row={row} />
                {row.decisionNote ? <p className="text-sm text-muted-foreground">&ldquo;{row.decisionNote}&rdquo;</p> : null}
              </li>
            ))}
          </ul>
        </CalmCard>
      ) : null}
    </div>
  );
}
