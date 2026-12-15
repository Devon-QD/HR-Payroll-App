import Link from "next/link";
import { ChevronLeft, ChevronRight, Clock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { HoursUpload } from "@/src/modules/payroll/components/hours-upload";
import type { HoursMonthRow } from "@/src/modules/payroll/data/get-time-sheets";
import { PAY_BASIS_LABEL } from "@/src/modules/payroll/lib/pay-basis";
import { TIME_SHEET_STATUS_LABEL } from "@/src/modules/payroll/lib/time-sheet-rules";

const STATUS_TONE = {
  NONE: "outline",
  DRAFT: "secondary",
  SUBMITTED: "default",
  APPROVED: "success",
} as const;

export function shiftMonth(periodKey: string, by: number): string {
  const [year, month] = periodKey.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1 + by, 1));
  return date.toISOString().slice(0, 7);
}

/** Payroll → Hours: who is paid by the day or the hour this month, and how far their hours are. */
export function HoursMonth({ periodKey, monthName, rows, canManage }: { periodKey: string; monthName: string; rows: HoursMonthRow[]; canManage: boolean }) {
  const waiting = rows.filter((row) => row.status !== "APPROVED").length;
  return (
    <div className="space-y-4" data-testid="hours-month">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeading icon={Clock}>Hours for {monthName}</SectionHeading>
        <div className="flex items-center gap-1">
          <Link href={`/payroll/hours?month=${shiftMonth(periodKey, -1)}`} aria-label="Month before" className={buttonVariants({ size: "sm", variant: "outline" })}>
            <ChevronLeft />
          </Link>
          <Link href={`/payroll/hours?month=${shiftMonth(periodKey, 1)}`} aria-label="Month after" className={buttonVariants({ size: "sm", variant: "outline" })}>
            <ChevronRight />
          </Link>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        People paid by the day or the hour are paid for approved hours only. One person enters and sends them; somebody else approves.
        Overtime is worked out from the overtime rules.
        {rows.length > 0 ? ` ${waiting === 0 ? "Everyone's hours are approved." : `${waiting} still to approve.`}` : ""}
      </p>
      {rows.length === 0 ? (
        <p className="rounded-lg border p-4 text-sm text-muted-foreground">
          Nobody is paid by the day or the hour in {monthName}. A contract&apos;s &quot;Paid&quot; setting says how it is paid.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {rows.map((row) => (
            <li key={row.employeeId} className="flex flex-wrap items-center justify-between gap-3 p-3" data-testid="hours-row">
              <div className="min-w-0">
                <Link className="font-medium hover:underline" href={`/payroll/hours/${row.employeeId}?month=${periodKey}`}>
                  {row.name}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {row.number} · {PAY_BASIS_LABEL[row.basis]} · {row.totalHours} h entered
                </p>
                <WhoDidWhat className="mt-1" steps={row.steps} />
              </div>
              <Badge variant={STATUS_TONE[row.status]}>{TIME_SHEET_STATUS_LABEL[row.status]}</Badge>
            </li>
          ))}
        </ul>
      )}
      {canManage && rows.length > 0 ? <HoursUpload periodKey={periodKey} monthName={monthName} /> : null}
    </div>
  );
}
