/**
 * Leave register: pure figures for one person or everyone over a period.
 * No Prisma imports, so the page, print view, Excel download and tests all
 * share one set of rules.
 *
 * Days come from each request's own day-by-day record (the days it was
 * charged, half days included), so a request that crosses the edge of the
 * period only counts the days inside it.
 */

export type LeaveCategory = "VACATION" | "SICK" | "PERSONAL" | "OTHER" | string;

export type ReportLeaveType = {
  id: string;
  code: string;
  name: string;
  category: LeaveCategory;
  isPaid: boolean;
  /** Fixed colour slot 0–4 from the organisation's own type order; -1 = "Other". */
  slot: number;
};

export type ReportLeaveDay = { date: string; quantity: number };

export type ReportLeaveRequest = {
  id: string;
  requestNumber: string | null;
  employeeId: string;
  employeeNumber: string;
  displayName: string;
  departmentName: string | null;
  leaveTypeId: string;
  /** Approved or received: counts as used once the day has come. */
  isApproved: boolean;
  statusLabel: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  /** Every charged day of the request (not only those in the period). */
  days: ReportLeaveDay[];
  approvedAt: string | null;
  approvedByName: string | null;
  /** Supporting document (medical certificate) for leave types that ask for one. */
  document?: "attached" | "received" | "waived" | "missing" | "not-needed";
};

export type ReportPeriod = { from: string; to: string };

/** Colour slots available for leave types; the rest fold into "Other". */
export const LEAVE_TYPE_SLOTS = 5;

export function roundDays(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatDays(value: number): string {
  return String(roundDays(value));
}

/** Give each leave type a fixed colour slot from the organisation's order, never from the filter. */
export function assignTypeSlots<T extends { id: string }>(types: readonly T[]): Map<string, number> {
  const slots = new Map<string, number>();
  types.forEach((type, index) => slots.set(type.id, index < LEAVE_TYPE_SLOTS ? index : -1));
  return slots;
}

export function addDaysIso(iso: string, days: number): string {
  const cursor = new Date(`${iso}T00:00:00.000Z`);
  cursor.setUTCDate(cursor.getUTCDate() + days);
  return cursor.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round(
    (Date.parse(`${toIso}T00:00:00.000Z`) - Date.parse(`${fromIso}T00:00:00.000Z`)) / 86_400_000,
  );
}

function weekday(iso: string): number {
  return new Date(`${iso}T00:00:00.000Z`).getUTCDay();
}

/** The same dates a year earlier (29 February falls on 28 February). */
export function shiftYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return new Date(Date.UTC(y + years, m - 1, Math.min(d, last))).toISOString().slice(0, 10);
}

export function previousYearPeriod(period: ReportPeriod): ReportPeriod {
  return { from: shiftYears(period.from, -1), to: shiftYears(period.to, -1) };
}

/**
 * Older requests may have no day-by-day record: spread the request's own
 * total over the chargeable days worked out the usual way.
 */
export function scaleDaysToTotal(days: readonly ReportLeaveDay[], total: number): ReportLeaveDay[] {
  const charged = days.filter((day) => day.quantity > 0);
  const sum = charged.reduce((acc, day) => acc + day.quantity, 0);
  if (sum <= 0 || !Number.isFinite(total) || total <= 0) {
    return charged.map((day) => ({ ...day }));
  }
  const factor = total / sum;
  return charged.map((day) => ({ date: day.date, quantity: roundDays(day.quantity * factor) }));
}

export type RequestInPeriod = ReportLeaveRequest & {
  daysInPeriod: number;
  /** Days that have come (and are approved). */
  used: number;
  /** Approved days still to come, and every day of a request not yet approved. */
  booked: number;
  /** Part of the request falls outside the period. */
  crossesEdge: boolean;
};

export function requestInPeriod(
  request: ReportLeaveRequest,
  period: ReportPeriod,
  today: string,
): RequestInPeriod {
  let inPeriod = 0;
  let used = 0;
  for (const day of request.days) {
    if (day.date < period.from || day.date > period.to || day.quantity <= 0) continue;
    inPeriod += day.quantity;
    if (request.isApproved && day.date <= today) used += day.quantity;
  }
  return {
    ...request,
    daysInPeriod: roundDays(inPeriod),
    used: roundDays(used),
    booked: roundDays(inPeriod - used),
    crossesEdge: request.startDate < period.from || request.endDate > period.to,
  };
}

export type TypeTotals = {
  leaveTypeId: string;
  used: number;
  booked: number;
  requests: number;
};

export function totalsByType(rows: readonly RequestInPeriod[]): Map<string, TypeTotals> {
  const totals = new Map<string, TypeTotals>();
  for (const row of rows) {
    const entry = totals.get(row.leaveTypeId) ?? { leaveTypeId: row.leaveTypeId, used: 0, booked: 0, requests: 0 };
    entry.used = roundDays(entry.used + row.used);
    entry.booked = roundDays(entry.booked + row.booked);
    entry.requests += row.daysInPeriod > 0 ? 1 : 0;
    totals.set(row.leaveTypeId, entry);
  }
  return totals;
}

/** "2026-12" keys from the month of `from` through the month of `to`. */
export function monthKeysBetween(from: string, to: string): string[] {
  const keys: string[] = [];
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const endKey = to.slice(0, 7);
  for (let guard = 0; guard < 600; guard += 1) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    keys.push(key);
    if (key >= endKey) break;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return keys;
}

export type MonthTypeCell = { used: number; booked: number };

/** Days per month and leave type within the period: used and booked ahead. */
export function monthlyByType(
  rows: readonly RequestInPeriod[],
  period: ReportPeriod,
  today: string,
): { months: string[]; byType: Map<string, MonthTypeCell[]> } {
  const months = monthKeysBetween(period.from, period.to);
  const index = new Map(months.map((key, i) => [key, i]));
  const byType = new Map<string, MonthTypeCell[]>();
  for (const row of rows) {
    for (const day of row.days) {
      if (day.date < period.from || day.date > period.to || day.quantity <= 0) continue;
      const i = index.get(day.date.slice(0, 7));
      if (i == null) continue;
      const cells = byType.get(row.leaveTypeId) ?? months.map(() => ({ used: 0, booked: 0 }));
      const cell = cells[i]!;
      if (row.isApproved && day.date <= today) cell.used = roundDays(cell.used + day.quantity);
      else cell.booked = roundDays(cell.booked + day.quantity);
      byType.set(row.leaveTypeId, cells);
    }
  }
  return { months, byType };
}

export type PacePoint = { date: string; used: number };

/**
 * Days used so far, day by day from the period start up to today (or the
 * period end), with the even pace from nothing to the whole entitlement.
 */
export function paceSeries(
  rows: readonly RequestInPeriod[],
  period: ReportPeriod,
  today: string,
  entitlement: number,
): { points: PacePoint[]; totalDays: number; elapsedDays: number; evenPaceToday: number; usedToday: number } {
  const totalDays = Math.max(1, daysBetween(period.from, period.to) + 1);
  const last = today < period.to ? today : period.to;
  const byDate = new Map<string, number>();
  for (const row of rows) {
    if (!row.isApproved) continue;
    for (const day of row.days) {
      if (day.date < period.from || day.date > last || day.quantity <= 0) continue;
      byDate.set(day.date, (byDate.get(day.date) ?? 0) + day.quantity);
    }
  }
  const points: PacePoint[] = [];
  let running = 0;
  if (last >= period.from) {
    for (let cursor = period.from; cursor <= last; cursor = addDaysIso(cursor, 1)) {
      running += byDate.get(cursor) ?? 0;
      points.push({ date: cursor, used: roundDays(running) });
    }
  }
  const elapsedDays = points.length;
  return {
    points,
    totalDays,
    elapsedDays,
    evenPaceToday: roundDays((entitlement * elapsedDays) / totalDays),
    usedToday: roundDays(running),
  };
}

/** One stretch of time off: back-to-back leave of one type, across weekends and holidays. */
export type Absence = {
  employeeId: string;
  leaveTypeId: string;
  start: string;
  end: string;
  /** Days charged inside the period. */
  days: number;
  requestIds: string[];
};

/**
 * Join requests of one person and type into separate absences: two requests
 * are one absence when only weekends and public holidays lie between them.
 * Only the part inside the period counts.
 */
export function buildAbsences(
  rows: readonly RequestInPeriod[],
  period: ReportPeriod,
  holidays: ReadonlySet<string>,
): Absence[] {
  const groups = new Map<string, { start: string; end: string; days: number; id: string; employeeId: string; leaveTypeId: string }[]>();
  for (const row of rows) {
    const inside = row.days.filter((day) => day.date >= period.from && day.date <= period.to && day.quantity > 0);
    if (inside.length === 0) continue;
    const key = `${row.employeeId}|${row.leaveTypeId}`;
    const list = groups.get(key) ?? [];
    list.push({
      start: inside[0]!.date,
      end: inside[inside.length - 1]!.date,
      days: inside.reduce((acc, day) => acc + day.quantity, 0),
      id: row.id,
      employeeId: row.employeeId,
      leaveTypeId: row.leaveTypeId,
    });
    groups.set(key, list);
  }

  const onlyRestDaysBetween = (afterIso: string, beforeIso: string): boolean => {
    for (let cursor = addDaysIso(afterIso, 1); cursor < beforeIso; cursor = addDaysIso(cursor, 1)) {
      const dow = weekday(cursor);
      if (dow !== 0 && dow !== 6 && !holidays.has(cursor)) return false;
    }
    return true;
  };

  const absences: Absence[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    let current: Absence | null = null;
    for (const part of list) {
      if (current && (part.start <= current.end || onlyRestDaysBetween(current.end, part.start))) {
        if (part.end > current.end) current.end = part.end;
        current.days = roundDays(current.days + part.days);
        current.requestIds.push(part.id);
        continue;
      }
      if (current) absences.push(current);
      current = {
        employeeId: part.employeeId,
        leaveTypeId: part.leaveTypeId,
        start: part.start,
        end: part.end,
        days: roundDays(part.days),
        requestIds: [part.id],
      };
    }
    if (current) absences.push(current);
  }
  absences.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return absences;
}

export type Frequency = {
  timesOff: number;
  totalDays: number;
  averageLength: number;
  shortest: number;
  longest: number;
  /** Average days from the start of one absence to the start of the next; null with fewer than two. */
  averageGap: number | null;
  oneDay: number;
  oneDayShare: number;
  /** Times off × times off × total days. */
  bradford: number;
  /** Absences starting on a Monday, ending on a Friday, or touching a public holiday. */
  besideWeekendOrHoliday: number;
};

export function frequencyOf(absences: readonly Absence[], holidays: ReadonlySet<string>): Frequency {
  const timesOff = absences.length;
  const totalDays = roundDays(absences.reduce((acc, a) => acc + a.days, 0));
  const lengths = absences.map((a) => a.days);
  const sorted = [...absences].sort((a, b) => (a.start < b.start ? -1 : 1));
  let gapSum = 0;
  for (let i = 1; i < sorted.length; i += 1) gapSum += daysBetween(sorted[i - 1]!.start, sorted[i]!.start);
  const oneDay = absences.filter((a) => a.days <= 1).length;
  const besideWeekendOrHoliday = absences.filter(
    (a) =>
      weekday(a.start) === 1 ||
      weekday(a.end) === 5 ||
      holidays.has(addDaysIso(a.start, -1)) ||
      holidays.has(addDaysIso(a.end, 1)),
  ).length;
  return {
    timesOff,
    totalDays,
    averageLength: timesOff ? roundDays(totalDays / timesOff) : 0,
    shortest: timesOff ? Math.min(...lengths) : 0,
    longest: timesOff ? Math.max(...lengths) : 0,
    averageGap: sorted.length > 1 ? Math.round(gapSum / (sorted.length - 1)) : null,
    oneDay,
    oneDayShare: timesOff ? Math.round((oneDay / timesOff) * 100) : 0,
    bradford: Math.round(timesOff * timesOff * totalDays),
    besideWeekendOrHoliday,
  };
}

export const LENGTH_BUCKETS = [
  { label: "1 day", min: 0, max: 1 },
  { label: "2–3 days", min: 1, max: 3 },
  { label: "4–5 days", min: 3, max: 5 },
  { label: "6–10 days", min: 5, max: 10 },
  { label: "Over 10 days", min: 10, max: Number.POSITIVE_INFINITY },
] as const;

export function lengthSpread(absences: readonly Absence[]): { label: string; value: number }[] {
  return LENGTH_BUCKETS.map((bucket) => ({
    label: bucket.label,
    value: absences.filter((a) => a.days > bucket.min && a.days <= bucket.max).length,
  }));
}

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri"] as const;

/** Days charged on each weekday (Monday–Friday) inside the period. */
export function weekdaySpread(rows: readonly RequestInPeriod[], period: ReportPeriod): number[] {
  const counts = [0, 0, 0, 0, 0];
  for (const row of rows) {
    for (const day of row.days) {
      if (day.date < period.from || day.date > period.to || day.quantity <= 0) continue;
      const dow = weekday(day.date);
      if (dow >= 1 && dow <= 5) counts[dow - 1] = roundDays(counts[dow - 1]! + day.quantity);
    }
  }
  return counts;
}

export const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Days charged in each calendar month (January–December) inside the period. */
export function monthOfYearSpread(rows: readonly RequestInPeriod[], period: ReportPeriod): number[] {
  const counts = Array.from({ length: 12 }, () => 0);
  for (const row of rows) {
    for (const day of row.days) {
      if (day.date < period.from || day.date > period.to || day.quantity <= 0) continue;
      const m = Number(day.date.slice(5, 7)) - 1;
      counts[m] = roundDays(counts[m]! + day.quantity);
    }
  }
  return counts;
}

export type BradfordBand = { upTo: number | null; label: string; tone: "neutral" | "warning" | "danger" };

/** Stored under this setting code (Settings → Leave → Absence patterns). */
export const BRADFORD_BANDS_SETTING = "leave.bradfordBands";

/** Starting bands; HR changes them in Settings. */
export const DEFAULT_BRADFORD_BANDS: BradfordBand[] = [
  { upTo: 49, label: "Low", tone: "neutral" },
  { upTo: 124, label: "Worth a chat", tone: "warning" },
  { upTo: null, label: "High", tone: "danger" },
];

export function bradfordBand(score: number, bands: readonly BradfordBand[]): BradfordBand {
  for (const band of bands) {
    if (band.upTo == null || score <= band.upTo) return band;
  }
  return bands[bands.length - 1] ?? DEFAULT_BRADFORD_BANDS[0]!;
}

/** Read stored bands; anything unusable falls back to the starting bands. */
export function parseBradfordBands(value: unknown): BradfordBand[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 6) return DEFAULT_BRADFORD_BANDS;
  const bands: BradfordBand[] = [];
  let previous = -1;
  for (const [i, raw] of value.entries()) {
    if (!raw || typeof raw !== "object") return DEFAULT_BRADFORD_BANDS;
    const entry = raw as Record<string, unknown>;
    const label = typeof entry.label === "string" ? entry.label.trim().slice(0, 40) : "";
    const tone = entry.tone === "warning" || entry.tone === "danger" ? entry.tone : "neutral";
    const isLast = i === value.length - 1;
    const upTo = isLast ? null : Number(entry.upTo);
    if (!label) return DEFAULT_BRADFORD_BANDS;
    if (!isLast && (!Number.isFinite(upTo) || (upTo as number) <= previous)) return DEFAULT_BRADFORD_BANDS;
    if (!isLast) previous = upTo as number;
    bands.push({ upTo: isLast ? null : Math.round(upTo as number), label, tone });
  }
  return bands;
}

export type PersonFrequency = {
  employeeId: string;
  employeeNumber: string;
  displayName: string;
  departmentName: string | null;
  days: number;
  frequency: Frequency;
};

/** One row per person with leave in the period, from their absences. */
export function frequencyByPerson(
  rows: readonly RequestInPeriod[],
  absences: readonly Absence[],
  holidays: ReadonlySet<string>,
): PersonFrequency[] {
  const people = new Map<string, Omit<PersonFrequency, "frequency" | "days">>();
  for (const row of rows) {
    if (row.daysInPeriod <= 0 || people.has(row.employeeId)) continue;
    people.set(row.employeeId, {
      employeeId: row.employeeId,
      employeeNumber: row.employeeNumber,
      displayName: row.displayName,
      departmentName: row.departmentName,
    });
  }
  return [...people.values()].map((person) => {
    const own = absences.filter((a) => a.employeeId === person.employeeId);
    const frequency = frequencyOf(own, holidays);
    return { ...person, days: frequency.totalDays, frequency };
  });
}

export function averageOf(values: readonly number[]): number {
  return values.length ? roundDays(values.reduce((acc, v) => acc + v, 0) / values.length) : 0;
}

export type TypeGroup<T> = { typeId: string; type: ReportLeaveType | undefined; rows: T[]; days: number };

/**
 * Rows grouped by leave type in the organisation's own type order (unknown
 * types last), keeping each group's rows in their incoming order.
 */
export function groupByType<T extends { leaveTypeId: string; daysInPeriod: number }>(
  rows: T[],
  types: ReportLeaveType[],
): TypeGroup<T>[] {
  const order = new Map(types.map((type, index) => [type.id, index]));
  const groups = new Map<string, TypeGroup<T>>();
  for (const row of rows) {
    const group = groups.get(row.leaveTypeId) ?? {
      typeId: row.leaveTypeId,
      type: types.find((type) => type.id === row.leaveTypeId),
      rows: [],
      days: 0,
    };
    group.rows.push(row);
    group.days = roundDays(group.days + row.daysInPeriod);
    groups.set(row.leaveTypeId, group);
  }
  return [...groups.values()].sort(
    (a, b) => (order.get(a.typeId) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.typeId) ?? Number.MAX_SAFE_INTEGER),
  );
}
