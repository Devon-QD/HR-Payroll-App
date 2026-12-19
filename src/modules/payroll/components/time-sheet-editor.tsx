"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { ConfirmDialog } from "@/src/components/app/overlays/confirm-dialog";
import { formatMoney } from "@/src/lib/format";
import { useChange } from "@/src/modules/governance/components/use-change";
import {
  approveTimeSheet,
  deleteTimeSheet,
  returnTimeSheet,
  saveTimeSheet,
  submitTimeSheet,
} from "@/src/modules/payroll/actions/manage-time-sheets";
import type { TimeSheetDetail } from "@/src/modules/payroll/data/get-time-sheets";
import { hoursPay } from "@/src/modules/payroll/lib/hours-pay";
import { WEEKDAY_NAMES, overtimeVersionOn } from "@/src/modules/payroll/lib/overtime-rules";
import { PAY_BASIS_PER } from "@/src/modules/payroll/lib/pay-basis";
import { TIME_SHEET_STATUS_LABEL, checkSheetDays } from "@/src/modules/payroll/lib/time-sheet-rules";

const money = (value: number) => formatMoney(value, { currency: "TTD" });

const parseHours = (value: string) => (value.trim() === "" ? 0 : Number(value.trim()));

/** Payroll → Hours → one person's month: enter, send, approve. */
export function TimeSheetEditor({ detail, canManage, currentUserId }: { detail: TimeSheetDetail; canManage: boolean; currentUserId: string }) {
  const saved = useMemo(() => detail.days.map((day) => (day.hours > 0 ? String(day.hours) : "")), [detail.days]);
  const [typed, setTyped] = useState<string[]>(saved);
  const [asking, setAsking] = useState<"long" | "return" | "delete" | null>(null);
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();
  const [reason, setReason] = useState("");
  const change = useChange();

  const locked = !canManage || detail.postedRun != null;
  const dirty = typed.some((value, index) => parseHours(value) !== parseHours(saved[index]!));
  const days = detail.days.map((day, index) => ({ date: day.date, hours: parseHours(typed[index]!) }));
  const problem = checkSheetDays({
    periodKey: detail.periodKey,
    days,
    contracts: detail.contracts,
    confirmLong: true,
    unitsPerHour: overtimeVersionOn(detail.overtime, `${detail.periodKey}-01`)?.unitsPerHour,
    longDayHours: detail.longDayHours,
  });
  const longDays = days.filter((day) => day.hours > detail.longDayHours).length;

  const pay = useMemo(() => {
    if (problem) return null;
    return hoursPay({
      days: days.map((day, index) => ({ ...day, publicHoliday: detail.days[index]!.holiday })),
      contextDays: detail.contextDays,
      segments: detail.segments,
      overtime: detail.overtime,
      leave: detail.paidLeave,
      holidays: detail.holidays,
      leaveDayHours: detail.leaveDayHours,
    });
  }, [days, detail, problem]);
  const total = pay ? pay.earnings.reduce((sum, line) => sum + line.amount, 0) : 0;

  const restDay = (date: string) => {
    const version = overtimeVersionOn(detail.overtime, date);
    return version ? version.restDays.includes(new Date(`${date}T12:00:00Z`).getUTCDay()) : false;
  };

  /** A normal day's hours on every working day the contract covers. */
  const fillNormal = () =>
    setTyped(
      detail.days.map((day, index) => {
        const weekday = new Date(`${day.date}T12:00:00Z`).getUTCDay();
        const working = day.workable && !day.holiday && !day.leave && !restDay(day.date) && weekday !== 6;
        return working ? String(day.normalHours) : typed[index]!;
      }),
    );

  const save = (confirmLong: boolean) =>
    change.run(
      () => saveTimeSheet({ employeeId: detail.employee.id, periodKey: detail.periodKey, days, confirmLong }),
      () => setAsking(null),
    );
  const basisWords = detail.segments.map((segment) => `${money(segment.rate)} ${PAY_BASIS_PER[segment.basis]}`);
  const sentByMe = detail.submittedById === currentUserId;

  return (
    <div className="space-y-4" data-testid="time-sheet">
      <Link href={`/payroll/hours?month=${detail.periodKey}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Hours for {detail.monthName}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {detail.employee.name} · {detail.monthName}
          </h2>
          <p className="text-sm text-muted-foreground">
            {detail.employee.number}
            {basisWords.length > 0 ? ` · ${[...new Set(basisWords)].join(", then ")}` : " · No daily or hourly contract this month"}
          </p>
          <WhoDidWhat className="mt-1" steps={detail.steps} waiting={detail.status === "SUBMITTED" ? ["Not approved yet"] : []} />
        </div>
        <Badge variant={detail.status === "APPROVED" ? "success" : detail.status === "SUBMITTED" ? "default" : "secondary"} data-testid="time-sheet-status">
          {TIME_SHEET_STATUS_LABEL[detail.status]}
        </Badge>
      </div>

      {detail.postedRun ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm">
          This month was paid in {detail.postedRun}, which is posted, so these hours can&apos;t change. Pay any difference through a correction run.
        </p>
      ) : null}
      {detail.returnNote && detail.status === "DRAFT" ? (
        <p className="rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm" data-testid="time-sheet-return-note">
          Sent back: {detail.returnNote}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-label="Hours by day" className="rounded-lg border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
            <p className="text-sm text-muted-foreground">Hours worked each day, as a decimal (7.5 is seven and a half), in the steps the overtime rules set.</p>
            {!locked ? (
              <Button type="button" variant="outline" size="sm" onClick={fillNormal} data-testid="time-sheet-fill">
                Fill normal days
              </Button>
            ) : null}
          </div>
          <ul className="divide-y">
            {detail.days.map((day, index) => {
              const weekday = WEEKDAY_NAMES[new Date(`${day.date}T12:00:00Z`).getUTCDay()]!;
              const notes = [
                day.holiday ? `Public holiday: ${day.holiday}` : null,
                day.leave ? `Leave (${day.leave})` : null,
                restDay(day.date) ? "Rest day" : null,
                day.workable ? null : "No daily or hourly contract",
              ].filter(Boolean);
              return (
                <li key={day.date} className="grid grid-cols-[6.5rem_1fr_6rem] items-center gap-3 px-3 py-1.5">
                  <label htmlFor={`hours-${day.date}`} className="text-sm">
                    <span className="font-medium">{weekday.slice(0, 3)}</span> {Number(day.date.slice(8))}
                  </label>
                  <span className="truncate text-xs text-muted-foreground">{notes.join(" · ")}</span>
                  <Input
                    id={`hours-${day.date}`}
                    data-testid={`hours-${day.date}`}
                    inputMode="decimal"
                    className="h-8 text-right tabular-nums"
                    disabled={locked || (!day.workable && parseHours(typed[index]!) === 0)}
                    value={typed[index]}
                    onChange={(event) => setTyped(typed.map((value, at) => (at === index ? event.target.value : value)))}
                  />
                </li>
              );
            })}
          </ul>
        </section>

        <aside className="space-y-4">
          <section aria-label="Pay for these hours" className="rounded-lg border p-3" data-testid="time-sheet-pay">
            <h3 className="font-semibold">Pay for these hours</h3>
            {problem ? (
              <p className="mt-2 text-sm text-destructive">{problem}</p>
            ) : pay && pay.earnings.length > 0 ? (
              <>
                <ul className="mt-2 space-y-2 text-sm">
                  {pay.earnings.map((line) => (
                    <li key={line.label}>
                      <div className="flex justify-between gap-3">
                        <span className="font-medium">{line.label}</span>
                        <span className="tabular-nums">{money(line.amount)}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">{line.detail}</p>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 flex justify-between border-t pt-2 text-sm font-semibold">
                  <span>
                    {pay.normalHours + pay.overtimeHours} h · {pay.overtimeHours} overtime
                    {pay.leaveDays > 0 ? ` · ${pay.leaveDays} leave` : ""}
                    {pay.holidayDays > 0 ? ` · ${pay.holidayDays} holiday` : ""}
                  </span>
                  <span className="tabular-nums" data-testid="time-sheet-total">{money(total)}</span>
                </p>
                {pay.warnings.map((warning) => (
                  <p key={warning} className="mt-1 text-xs text-warning-ink">{warning}</p>
                ))}
                <p className="mt-1 text-xs text-muted-foreground">Before PAYE, NIS and Health Surcharge, which the pay run works out.</p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">No hours entered.</p>
            )}
          </section>

          {!locked ? (
            <section aria-label="Next step" className="space-y-2 rounded-lg border p-3">
              {change.error ? <p className="text-sm text-destructive">{change.error}</p> : null}
              {dirty || detail.status === "NONE" ? (
                <>
                  <Button
                    type="button"
                    className="w-full"
                    disabled={change.pending || problem != null}
                    onClick={() => (longDays > 0 ? setAsking("long") : save(false))}
                    data-testid="time-sheet-save"
                  >
                    Save hours
                  </Button>
                  {detail.status === "APPROVED" || detail.status === "SUBMITTED" ? (
                    <p className="text-xs text-muted-foreground">Saving changes takes the approval away; they need approving again.</p>
                  ) : null}
                  {dirty ? (
                    <Button type="button" variant="ghost" className="w-full" onClick={() => setTyped(saved)} disabled={change.pending}>
                      Undo changes
                    </Button>
                  ) : null}
                </>
              ) : detail.status === "DRAFT" ? (
                <Button
                  type="button"
                  className="w-full"
                  disabled={change.pending}
                  onClick={() => change.run(() => submitTimeSheet({ employeeId: detail.employee.id, periodKey: detail.periodKey }))}
                  data-testid="time-sheet-submit"
                >
                  Send for approval
                </Button>
              ) : detail.status === "SUBMITTED" ? (
                <>
                  <Button
                    type="button"
                    className="w-full"
                    disabled={change.pending || sentByMe}
                    onClick={() => change.run(() => approveTimeSheet({ employeeId: detail.employee.id, periodKey: detail.periodKey }))}
                    data-testid="time-sheet-approve"
                  >
                    Approve hours
                  </Button>
                  {sentByMe ? <p className="text-xs text-muted-foreground">You sent these, so somebody else approves them.</p> : null}
                  <Button type="button" variant="outline" className="w-full" disabled={change.pending} onClick={() => setAsking("return")} data-testid="time-sheet-return">
                    Send back
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm">Approved: open pay runs for {detail.monthName} pay these hours.</p>
                  <Button type="button" variant="outline" className="w-full" disabled={change.pending} onClick={() => setAsking("return")} data-testid="time-sheet-reopen">
                    Reopen
                  </Button>
                </>
              )}
              {deletionAllowed && detail.status !== "NONE" && detail.status !== "APPROVED" && !dirty ? (
                <Button type="button" variant="ghost" className="w-full text-destructive" disabled={change.pending} onClick={() => setAsking("delete")} data-testid="time-sheet-delete">
                  Delete these hours
                </Button>
              ) : null}
            </section>
          ) : null}
        </aside>
      </div>

      <ConfirmDialog
        open={asking === "long"}
        onOpenChange={(open) => (open ? null : setAsking(null))}
        title="Save long days?"
        description={`${longDays} ${longDays === 1 ? "day has" : "days have"} more than ${detail.longDayHours} hours. Save only if that is right.`}
        confirmLabel="Save"
        pending={change.pending}
        onConfirm={() => save(true)}
      />
      <ConfirmDialog
        open={asking === "return"}
        onOpenChange={(open) => (open ? null : setAsking(null))}
        title={detail.status === "APPROVED" ? "Reopen these hours?" : "Send these hours back?"}
        description={
          detail.status === "APPROVED"
            ? "They stop being paid until they are approved again. If a draft pay run pays them, this person is left out of it until then."
            : "They go back to be changed, with your reason."
        }
        confirmLabel={detail.status === "APPROVED" ? "Reopen" : "Send back"}
        pending={change.pending}
        onConfirm={() =>
          change.run(
            () => returnTimeSheet({ employeeId: detail.employee.id, periodKey: detail.periodKey, reason }),
            () => {
              setAsking(null);
              setReason("");
            },
          )
        }
      >
        <label className="text-sm font-medium" htmlFor="time-sheet-reason">
          What needs changing
        </label>
        <Textarea id="time-sheet-reason" data-testid="time-sheet-reason" value={reason} onChange={(event) => setReason(event.target.value)} rows={3} />
        {change.error ? <p className="text-sm text-destructive">{change.error}</p> : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === "delete"}
        onOpenChange={(open) => (open ? null : setAsking(null))}
        title="Delete these hours?"
        description={`All hours entered for ${detail.employee.name} in ${detail.monthName} are removed.`}
        confirmLabel="Delete"
        tone="destructive"
        pending={change.pending}
        onConfirm={() => change.run(() => deleteTimeSheet({ employeeId: detail.employee.id, periodKey: detail.periodKey }), () => setAsking(null))}
      />
    </div>
  );
}
