/** What the Today card on My Profile lists. Pure: dates are ISO days. */
import { formatDisplayDate } from "@/src/lib/format";
import { nextWorkday } from "@/src/modules/hr/lib/leave-forecast";
import type { MeOverviewAttentionItem } from "@/src/modules/hr/lib/me-overview-attention-items";
import { addIsoDays } from "@/src/modules/hr/lib/whos-out-live";

export type MyTodayRow = {
  id: string;
  kind: "attention" | "leave" | "payslip" | "holiday";
  title: string;
  detail: string | null;
  /** The link's word, said with the title for screen readers. */
  action: string;
  href: string | null;
};

/** A payslip stays on Today this long after it is released. */
export const PAYSLIP_FRESH_DAYS = 21;
/** Leave and holidays further off than this wait on their own pages. */
export const LEAVE_AHEAD_DAYS = 60;
export const HOLIDAY_AHEAD_DAYS = 14;

const WAITING = new Set(["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"]);

export type MyLeaveAhead = { id: string; type: string; status: string; startDate: string; endDate: string };

const range = (start: string, end: string) => (start === end ? formatDisplayDate(start) : `${formatDisplayDate(start)} to ${formatDisplayDate(end)}`);

function leaveRow(leave: MyLeaveAhead, today: string, holidays: readonly string[]): MyTodayRow {
  const waiting = WAITING.has(leave.status);
  const back = nextWorkday(leave.endDate, holidays);
  const title = waiting ? `${leave.type} waiting for approval` : leave.startDate <= today ? `You are on ${leave.type.toLowerCase()}` : `${leave.type} approved`;
  return {
    id: `leave-${leave.id}`,
    kind: "leave",
    title,
    detail: `${range(leave.startDate, leave.endDate)}${!waiting && back ? ` · back ${formatDisplayDate(back)}` : ""}`,
    action: "Open",
    href: `/people/leave/${leave.id}`,
  };
}

export function buildMyToday(input: {
  today: string;
  attention: MeOverviewAttentionItem[];
  /** Waiting or approved, not over yet. */
  leave: MyLeaveAhead[];
  payslip: { id: string; periodName: string; releasedOn: string } | null;
  holidays: { id: string; name: string; date: string }[];
}): MyTodayRow[] {
  const { today } = input;
  const rows: MyTodayRow[] = input.attention.map((item) => ({ id: item.key, kind: "attention", title: item.label, detail: item.detail ?? null, action: "Open", href: item.href }));
  const holidayDates = input.holidays.map((h) => h.date);

  const leave = input.leave
    .filter((l) => l.endDate >= today && (WAITING.has(l.status) || l.startDate <= addIsoDays(today, LEAVE_AHEAD_DAYS)))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  // The next one waiting and the next one approved; the rest are on Leave.
  for (const next of [leave.find((l) => !WAITING.has(l.status)), leave.find((l) => WAITING.has(l.status))]) {
    if (next) rows.push(leaveRow(next, today, holidayDates));
  }

  if (input.payslip && input.payslip.releasedOn >= addIsoDays(today, -PAYSLIP_FRESH_DAYS)) {
    rows.push({ id: "payslip", kind: "payslip", title: `${input.payslip.periodName} payslip`, detail: "Ready to read", action: "Open", href: `/me/payslip?payslipId=${input.payslip.id}` });
  }

  const holiday = input.holidays.filter((h) => h.date >= today && h.date <= addIsoDays(today, HOLIDAY_AHEAD_DAYS)).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (holiday) rows.push({ id: `holiday-${holiday.id}`, kind: "holiday", title: holiday.name, detail: `Public holiday · ${holiday.date === today ? "today" : formatDisplayDate(holiday.date)}`, action: "", href: null });
  return rows;
}

/** "Nothing needs you today", or how many things do. */
export function needsYouLine(rows: readonly MyTodayRow[], stepsLeft = 0): string {
  const count = rows.filter((r) => r.kind === "attention").length + (stepsLeft > 0 ? 1 : 0);
  return count === 0 ? "Nothing needs you today" : count === 1 ? "1 thing needs you" : `${count} things need you`;
}
