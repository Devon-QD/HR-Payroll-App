/**
 * Pay engine: which days of approved paid leave a daily-paid or hourly-paid
 * person is paid for. The days are counted the way leave counts them
 * (lib/leave-day-math.ts: Monday to Friday, public holidays not charged,
 * sick leave's sandwich weekends), up to the amount the request took.
 * Client-safe: pure.
 */
import { buildChargeableLeaveDays } from "@/src/modules/hr/lib/leave-day-math";

export type PaidLeaveRequest = {
  startDate: string;
  endDate: string;
  /** What the request took: days, or hours when the leave type counts hours. */
  quantity: number;
  unit: "DAYS" | "HOURS";
  name: string;
  category: string | null;
  /** Leave type choice: charge a weekend between two leave days. Null: sick leave only. */
  chargesWeekendBetween?: boolean | null;
};

/** One day of paid leave: part of a day (`days`), or hours for leave counted in hours. */
export type LeaveDay = { date: string; name: string; days?: number; hours?: number };

export function paidLeaveDays(requests: readonly PaidLeaveRequest[], holidayDates: readonly string[], from: string, to: string): LeaveDay[] {
  const out: LeaveDay[] = [];
  for (const request of requests) {
    const charged = buildChargeableLeaveDays(request.startDate, request.endDate, [...holidayDates], request.category, request.chargesWeekendBetween).filter((day) => day.quantity > 0);
    if (charged.length === 0 || !(request.quantity > 0)) continue;
    if (request.unit === "HOURS") {
      const each = Math.round((request.quantity / charged.length) * 100) / 100;
      for (const day of charged) if (day.date >= from && day.date <= to) out.push({ date: day.date, name: request.name, hours: each });
      continue;
    }
    // A half day, or a request for fewer days than its dates cover: the last days take less.
    let left = request.quantity;
    for (const day of charged) {
      const part = Math.min(day.quantity, left);
      left -= part;
      if (part > 0 && day.date >= from && day.date <= to) out.push({ date: day.date, name: request.name, days: part });
      if (left <= 0) break;
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
