"use client";

import { useState, useTransition } from "react";
import { CirclePause, CirclePlay } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionHeading } from "@/src/components/ui/section-heading";
import {
  endEmployeePayrollSuspension,
  suspendEmployeePayroll,
  type PayrollSuspensionActionResult,
} from "@/src/modules/payroll/actions/manage-payroll-suspensions";
import type { PayrollSuspensionRecord } from "@/src/modules/payroll/data/get-payroll-suspensions";

type Field = NonNullable<PayrollSuspensionActionResult["field"]>;

/**
 * "No pay" months for one employee. Pay runs for a suspended month create
 * the employee's payslip as excluded (re-includable on the run); payment
 * instructions are left exactly as they are.
 *
 * Toasts come from the action result, not an effect: the row that was
 * submitted moves to history on success and would unmount first.
 */
export function PayrollSuspensionPanel({
  employeeId,
  defaultMonth,
  suspensions,
  canManage,
}: {
  employeeId: string;
  /** YYYY-MM, usually the current month. */
  defaultMonth: string;
  suspensions: PayrollSuspensionRecord[];
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [fromMonth, setFromMonth] = useState(defaultMonth);
  const [toMonth, setToMonth] = useState(defaultMonth);
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<{ field: Field; message: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const [endingId, setEndingId] = useState<string | null>(null);

  const current = suspensions.filter((row) => row.isOpen);
  const past = suspensions.filter((row) => !row.isOpen);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldError(null);
    startTransition(async () => {
      const result = await suspendEmployeePayroll({
        employeeId,
        fromMonth,
        toMonth,
        reason,
      });
      if (result.status === "success") {
        toast.success(result.message);
        setOpen(false);
        setReason("");
      } else {
        toast.error(result.message);
        if (result.field) {
          setFieldError({ field: result.field, message: result.message });
        }
      }
    });
  }

  function end(suspensionId: string) {
    setEndingId(suspensionId);
    startTransition(async () => {
      const result = await endEmployeePayrollSuspension({
        employeeId,
        suspensionId,
      });
      setEndingId(null);
      if (result.status === "success") {
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }
    });
  }

  const errorFor = (field: Field) =>
    fieldError?.field === field ? fieldError.message : null;

  return (
    <section
      id="payroll-suspension"
      className="mb-10 min-w-0 scroll-mt-28"
      data-testid="payroll-suspension"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <CirclePause className="size-4 shrink-0 text-muted-foreground" />
          <SectionHeading>No-pay months</SectionHeading>
          {current.length > 0 ? (
            <Badge variant="warning">Payroll suspended</Badge>
          ) : null}
        </div>
        {canManage && !open ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setOpen(true)}
          >
            <CirclePause />
            Suspend payroll
          </Button>
        ) : null}
      </div>
      <p className="mt-1 text-pretty text-xs text-muted-foreground">
        For months with no pay. Pay runs for those months leave this person
        out (shown as excluded, with the reason) — no payslip figures, PAYE,
        NIS or bank payment. Payment instructions are kept as they are.
      </p>

      {open ? (
        <form
          onSubmit={submit}
          className="mt-4 grid min-w-0 gap-4 rounded-md border border-border/70 p-4 sm:grid-cols-2"
        >
          <div className="min-w-0 space-y-1.5">
            <label className="text-sm font-medium" htmlFor="suspension-from">
              First month with no pay
            </label>
            <Input
              id="suspension-from"
              type="month"
              value={fromMonth}
              onChange={(event) => setFromMonth(event.target.value)}
              required
              aria-invalid={Boolean(errorFor("fromMonth"))}
            />
            {errorFor("fromMonth") ? (
              <p className="text-xs text-destructive">{errorFor("fromMonth")}</p>
            ) : null}
          </div>
          <div className="min-w-0 space-y-1.5">
            <label className="text-sm font-medium" htmlFor="suspension-to">
              Last month with no pay
            </label>
            <Input
              id="suspension-to"
              type="month"
              value={toMonth}
              onChange={(event) => setToMonth(event.target.value)}
              aria-invalid={Boolean(errorFor("toMonth"))}
            />
            <p
              className={
                errorFor("toMonth")
                  ? "text-xs text-destructive"
                  : "text-xs text-muted-foreground"
              }
            >
              {errorFor("toMonth") ?? "Leave blank to keep it suspended until you end it."}
            </p>
          </div>
          <div className="min-w-0 space-y-1.5 sm:col-span-2">
            <label className="text-sm font-medium" htmlFor="suspension-reason">
              Reason
            </label>
            <Input
              id="suspension-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={300}
              required
              placeholder="e.g. Unpaid leave"
              aria-invalid={Boolean(errorFor("reason"))}
            />
            {errorFor("reason") ? (
              <p className="text-xs text-destructive">{errorFor("reason")}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setOpen(false);
                setFieldError(null);
              }}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              <CirclePause />
              {pending ? "Suspending…" : "Suspend payroll"}
            </Button>
          </div>
        </form>
      ) : null}

      {current.length > 0 ? (
        <div className="mt-4 space-y-3">
          {current.map((row) => (
            <div
              key={row.id}
              className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md border border-border/70 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">{row.rangeLabel}</p>
                <p className="text-pretty text-xs text-muted-foreground">
                  {row.reason}
                </p>
              </div>
              {canManage ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => end(row.id)}
                >
                  <CirclePlay />
                  {endingId === row.id ? "Resuming…" : "Resume pay"}
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      ) : !open ? (
        <p className="mt-3 text-sm text-muted-foreground">
          No months suspended — this person is paid in every pay run.
        </p>
      ) : null}

      {past.length > 0 ? (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Earlier suspensions ({past.length})
          </summary>
          <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
            {past.map((row) => (
              <li key={row.id} className="text-pretty">
                <span className="font-medium text-foreground">
                  {row.rangeLabel}
                </span>{" "}
                — {row.reason}
                {row.endedAt ? ` (ended ${row.endedAt.slice(0, 10)})` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
