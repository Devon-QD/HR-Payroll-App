/**
 * Pure helpers behind the dashboard spotlight: types, date maths and the
 * sentences it shows. Kept free of Prisma so they can be unit-tested.
 */

import type { NumberGraph } from "@/src/core/dashboard/number-graphs";

export type SpotlightTone = "default" | "success" | "warning" | "danger";

export type SpotlightMetric = {
  key: "people" | "payroll" | "leave" | "on-leave" | "probation" | "contracts";
  /** Tile label. */
  title: string;
  /** Tile figure. */
  value: string;
  /** One sentence that says what the figure means today. */
  summary: string;
  tone: SpotlightTone;
  href: string;
  /** The card's graph. None when there is nothing to compare yet. */
  graph: NumberGraph | null;
  /** Set when there is nothing to look at: the tile becomes this short link on the All clear line. */
  clear?: string;
};

/** "Ann", "Ann and Ben", or "Ann, Ben and 3 more". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

export type ComingUpKind =
  | "holiday"
  | "probation"
  | "contract"
  | "document"
  | "starter"
  | "leaver"
  | "away"
  | "birthday"
  | "anniversary"
  | "task"
  | "payroll";

export type ComingUpItem = {
  id: string;
  /** yyyy-mm-dd */
  date: string;
  /** Last day, when the item spans several days (leave). Same as `date` otherwise. */
  endDate?: string;
  kind: ComingUpKind;
  title: string;
  detail: string;
  href: string | null;
  /** The shared colour of the leave, when somebody is away. */
  leaveColour?: string;
  /** Set when the row is about one person. */
  employeeId?: string;
  personName?: string;
  photoUrl?: string | null;
};

const DAY_MS = 86_400_000;

export function addDaysIso(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** Monday of the week holding `isoDate`. */
export function mondayOf(isoDate: string): string {
  const weekday = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDaysIso(isoDate, weekday === 0 ? -6 : 1 - weekday);
}

/**
 * The last `count` months ending with the month of `isoDate`, oldest first.
 * `end` is the month's last day, except the current month, which ends on `isoDate`.
 */
export function monthEndsBack(
  isoDate: string,
  count: number,
): { label: string; end: string }[] {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7)) - 1;
  const out: { label: string; end: string }[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const first = new Date(Date.UTC(year, month - back, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    const lastIso = last.toISOString().slice(0, 10);
    out.push({
      label: new Intl.DateTimeFormat("en-TT", { month: "short", timeZone: "UTC" }).format(first),
      end: back === 0 && lastIso > isoDate ? isoDate.slice(0, 10) : lastIso,
    });
  }
  return out;
}

/** Staff on the books on `isoDate`: hired by then and not yet gone. */
export function headcountAt(
  rows: { hireDate: string; terminationDate: string | null; isArchived: boolean }[],
  isoDate: string,
): number {
  return rows.filter((row) => {
    if (row.hireDate > isoDate) return false;
    if (row.terminationDate) return row.terminationDate > isoDate;
    return !row.isArchived;
  }).length;
}

export function describeHeadcount({
  joined,
  left,
  startingLater = 0,
}: {
  joined: number;
  left: number;
  /** Counted as active already, with a first day still to come. */
  startingLater?: number;
}): string {
  const year = joined === 0 && left === 0 ? "Nobody has joined or left this year." : `${joined} joined this year, ${left} left.`;
  return startingLater > 0 ? `${year} ${startingLater} ${startingLater === 1 ? "starts" : "start"} later.` : year;
}

const MONEY = new Intl.NumberFormat("en-TT", {
  style: "currency",
  currency: "TTD",
  currencyDisplay: "narrowSymbol",
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatCompactMoney(value: number): string {
  return `TT${MONEY.format(value)}`;
}

/** An open run says how long is left; a posted one, its gross pay against the period before. */
export function describePayroll(input: {
  status: string;
  periodName: string;
  periodEnd: string | null;
  today: string;
  posted: { label: string; gross: number }[];
}): string {
  const { status, periodName, periodEnd, today, posted } = input;
  if (status === "DRAFT" || status === "APPROVED") {
    const stage = status === "DRAFT" ? "Draft" : "Approved, not yet posted";
    if (!periodEnd || periodEnd < today) return `${stage}.`;
    const days = Math.round((Date.parse(periodEnd) - Date.parse(today)) / DAY_MS);
    return `${stage}. The period ends ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}.`;
  }
  const last = posted.at(-1);
  if (!last || last.label !== periodName) return "Posted.";
  return `Posted. ${grossSentence(last, posted.at(-2))}.`;
}

/** "Gross TT$262K, up 9.2% on November 2026", with no full stop. */
export function grossSentence(
  period: { label: string; gross: number },
  before: { label: string; gross: number } | undefined,
): string {
  const gross = `Gross ${formatCompactMoney(period.gross)}`;
  if (!before || before.gross <= 0) return gross;
  const change = ((period.gross - before.gross) / before.gross) * 100;
  if (Math.abs(change) < 0.05) return `${gross}, level with ${before.label}`;
  return `${gross}, ${change > 0 ? "up" : "down"} ${Math.abs(change).toFixed(1)}% on ${before.label}`;
}

/** This year's (or next year's) date for a month-and-day that comes around yearly. */
export function annualOccurrence(date: string, today: string): string {
  const thisYear = `${today.slice(0, 4)}${date.slice(4, 10)}`;
  return thisYear >= today ? thisYear : `${Number(today.slice(0, 4)) + 1}${date.slice(4, 10)}`;
}

/** This year's (or next year's) date for a recurring holiday. */
export function holidayOccurrence(date: string, isRecurring: boolean, today: string): string {
  if (!isRecurring) return date;
  return annualOccurrence(date, today);
}

export function buildComingUp(input: {
  today: string;
  end: string;
  holidays: { id: string; name: string; date: string; isRecurring: boolean }[];
  /**
   * Contract ends that are not already in Needs you. Probation endings are
   * omitted: they are listed there.
   */
  contracts: { id: string; employeeId: string; employeeName: string; endDate: string; positionTitle: string }[];
  /** Documents running out, for HR. */
  documents?: { id: string; employeeId: string; name: string; title: string; date: string; detail: string; href: string }[];
  starters: { id: string; name: string; date: string }[];
  leavers?: { id: string; name: string; date: string }[];
  /** Approved leave overlapping the window. `date` is the start, or today if they are already away. */
  away?: { id: string; employeeId: string; name: string; date: string; endDate?: string; detail: string; leaveColour?: string; href: string }[];
  birthdays?: { id: string; name: string; date: string }[];
  anniversaries?: { id: string; name: string; date: string; years: number }[];
  tasks: { id: string; label: string; employeeId: string; employeeName: string | null; dueAt: string | null; href: string; kind: "onboarding" | "offboarding" }[];
  payPeriod: { id: string; name: string; date: string } | null;
  limit?: number;
}): ComingUpItem[] {
  const { today, end } = input;
  const inWindow = (date: string) => date >= today && date <= end;
  const items: ComingUpItem[] = [];

  const seenHolidays = new Set<string>();
  for (const holiday of input.holidays) {
    const date = holidayOccurrence(holiday.date.slice(0, 10), holiday.isRecurring, today);
    const key = `${date}:${holiday.name}`;
    if (!inWindow(date) || seenHolidays.has(key)) continue;
    seenHolidays.add(key);
    items.push({ id: `holiday-${holiday.id}`, date, kind: "holiday", title: holiday.name, detail: "Public holiday", href: null });
  }
  for (const contract of input.contracts) {
    const date = contract.endDate.slice(0, 10);
    if (!inWindow(date)) continue;
    items.push({
      id: `contract-${contract.id}`,
      date,
      kind: "contract",
      title: `${contract.employeeName}'s contract ends`,
      detail: contract.positionTitle,
      href: `/people/employees/${contract.employeeId}/contracts/${contract.id}`,
    });
  }
  for (const document of input.documents ?? []) {
    if (!inWindow(document.date)) continue;
    items.push({
      id: `document-${document.id}`,
      date: document.date,
      kind: "document",
      title: document.title,
      detail: document.detail,
      href: document.href,
      employeeId: document.employeeId,
      personName: document.name,
    });
  }
  for (const starter of input.starters) {
    if (!inWindow(starter.date)) continue;
    items.push({
      id: `starter-${starter.id}`,
      date: starter.date,
      kind: "starter",
      title: `${starter.name} starts`,
      detail: "First day",
      href: `/people/employees/${starter.id}`,
      employeeId: starter.id,
      personName: starter.name,
    });
  }
  for (const leaver of input.leavers ?? []) {
    if (!inWindow(leaver.date)) continue;
    items.push({
      id: `leaver-${leaver.id}`,
      date: leaver.date,
      kind: "leaver",
      title: `${leaver.name}'s last day`,
      detail: "Leaving",
      href: `/people/employees/${leaver.id}`,
      employeeId: leaver.id,
      personName: leaver.name,
    });
  }
  for (const person of input.away ?? []) {
    if (!inWindow(person.date)) continue;
    items.push({
      id: `away-${person.id}`,
      date: person.date,
      ...(person.endDate && person.endDate > person.date ? { endDate: person.endDate } : {}),
      kind: "away",
      title: `${person.name} is away`,
      detail: person.detail,
      ...(person.leaveColour ? { leaveColour: person.leaveColour } : {}),
      href: person.href,
      employeeId: person.employeeId,
      personName: person.name,
    });
  }
  for (const person of input.birthdays ?? []) {
    if (!inWindow(person.date)) continue;
    items.push({
      id: `birthday-${person.id}`,
      date: person.date,
      kind: "birthday",
      title: `${person.name}'s birthday`,
      detail: "Birthday",
      href: `/people/employees/${person.id}`,
      employeeId: person.id,
      personName: person.name,
    });
  }
  for (const person of input.anniversaries ?? []) {
    if (!inWindow(person.date)) continue;
    items.push({
      id: `anniversary-${person.id}`,
      date: person.date,
      kind: "anniversary",
      title: `${person.name}'s work anniversary`,
      detail: person.years === 1 ? "1 year" : `${person.years} years`,
      href: `/people/employees/${person.id}`,
      employeeId: person.id,
      personName: person.name,
    });
  }
  for (const task of input.tasks) {
    const date = task.dueAt?.slice(0, 10);
    if (!date || !inWindow(date)) continue;
    items.push({
      id: `task-${task.id}`,
      date,
      kind: "task",
      title: task.label,
      detail: `${task.kind === "onboarding" ? "Onboarding" : "Offboarding"} · ${task.employeeName ?? "for you"}`,
      href: task.href,
    });
  }
  if (input.payPeriod && inWindow(input.payPeriod.date)) {
    items.push({
      id: `payroll-${input.payPeriod.id}`,
      date: input.payPeriod.date,
      kind: "payroll",
      title: `${input.payPeriod.name} pay period ends`,
      detail: "Calculate, approve and post the run",
      href: `/payroll/runs/${input.payPeriod.id}`,
    });
  }

  return items
    .sort((a, b) => (a.date === b.date ? a.title.localeCompare(b.title) : a.date < b.date ? -1 : 1))
    .slice(0, input.limit ?? 12);
}

/** The next holiday or starter, for a morning when nothing needs a decision. */
export function quietMorningLine(items: ComingUpItem[], today: string): string | null {
  const next = items
    .filter((item) => item.kind === "holiday" || item.kind === "starter")
    .sort((a, b) => (a.date === b.date ? a.title.localeCompare(b.title) : a.date < b.date ? -1 : 1))[0];
  if (!next) return null;
  const days = Math.round(
    (Date.parse(`${next.date}T00:00:00Z`) - Date.parse(`${today.slice(0, 10)}T00:00:00Z`)) / 86_400_000,
  );
  if (next.kind === "holiday") {
    if (days <= 0) return `${next.title} is today`;
    if (days === 1) return `${next.title} is tomorrow`;
    return `${next.title} in ${days} days`;
  }
  if (days <= 0) return `${next.title} today`;
  if (days === 1) return `${next.title} tomorrow`;
  return `${next.title} in ${days} days`;
}

export type ComingUpDay = {
  /** yyyy-mm-dd */
  date: string;
  /** 1–31 */
  day: number;
  /** "M", "T", … */
  initial: string;
  isToday: boolean;
  /** Before today: nothing on it is still coming up. */
  isPast: boolean;
  /** How many Coming up items fall on it. */
  count: number;
  /** Set when one kind of leave is all there is that day. */
  leaveColour?: string;
};

const WEEKDAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * Coming up's week strip: Monday to Sunday of the week `weekOffset` weeks
 * after the one holding `today`, each day with its item count.
 */
export function comingUpWeek(
  today: string,
  weekOffset: number,
  items: readonly Pick<ComingUpItem, "date" | "endDate" | "leaveColour">[],
): ComingUpDay[] {
  const monday = addDaysIso(mondayOf(today), weekOffset * 7);
  const counts = new Map<string, number>();
  const colours = new Map<string, Set<string | undefined>>();
  for (const item of items) {
    // Leave counts on every day it covers, not just the first.
    for (let index = 0; index < 7; index += 1) {
      const date = addDaysIso(monday, index);
      if (!comingUpOn(item, date)) continue;
      counts.set(date, (counts.get(date) ?? 0) + 1);
      colours.set(date, (colours.get(date) ?? new Set()).add(item.leaveColour));
    }
  }
  return WEEKDAY_INITIALS.map((initial, index) => {
    const date = addDaysIso(monday, index);
    const [only, ...rest] = colours.get(date) ?? [];
    return {
      date,
      day: Number(date.slice(8, 10)),
      initial,
      isToday: date === today,
      isPast: date < today,
      count: counts.get(date) ?? 0,
      ...(only && rest.length === 0 ? { leaveColour: only } : {}),
    };
  });
}

/** True when the item falls on `date` (any day of a multi-day item). */
export function comingUpOn(item: Pick<ComingUpItem, "date" | "endDate">, date: string): boolean {
  return item.date === date || (item.endDate != null && item.date <= date && item.endDate >= date);
}

/** How many weeks forward the strip may go: up to the week of the last item. */
export function comingUpLastWeekOffset(
  today: string,
  items: readonly Pick<ComingUpItem, "date">[],
): number {
  const last = items.reduce((max, item) => (item.date > max ? item.date : max), today);
  const days = (Date.parse(`${mondayOf(last)}T00:00:00Z`) - Date.parse(`${mondayOf(today)}T00:00:00Z`)) / DAY_MS;
  return Math.max(0, Math.round(days / 7));
}
