/**
 * What the leave calendar can show besides leave, and the switches that turn
 * each kind on or off. Client-safe and free of Prisma so it can be tested.
 */
import { LEAVE_COLOURS } from "@/src/modules/hr/lib/leave-colours";

export const CALENDAR_KINDS = [
  "vacation",
  "sick",
  "personal",
  "other-leave",
  "holiday",
  "birthday",
  "anniversary",
  "probation",
  "contract",
  "document",
  "starter",
  "leaver",
  "task",
  "payroll",
  "sick-case",
] as const;

export type CalendarKind = (typeof CALENDAR_KINDS)[number];

export const CALENDAR_LEAVE_KINDS = ["vacation", "sick", "personal", "other-leave"] as const;
export type CalendarLeaveKind = (typeof CALENDAR_LEAVE_KINDS)[number];
export type CalendarEventKind = Exclude<CalendarKind, CalendarLeaveKind | "holiday">;

export const CALENDAR_KIND_LABELS: Record<CalendarKind, string> = {
  vacation: "Vacation",
  sick: "Sick leave",
  personal: "Personal leave",
  "other-leave": "Other leave",
  holiday: "Public holidays",
  birthday: "Birthdays",
  anniversary: "Work anniversaries",
  probation: "Probation endings",
  contract: "Contract endings",
  document: "Documents running out",
  starter: "New starters",
  leaver: "Last days",
  task: "My onboarding tasks",
  payroll: "Pay period end",
  "sick-case": "Sick leave cases",
};

/** Accent per kind. The leave ones match the leave bars. */
export const CALENDAR_KIND_COLOURS: Record<CalendarKind, string> = {
  vacation: LEAVE_COLOURS.vacation,
  sick: LEAVE_COLOURS.sick,
  personal: LEAVE_COLOURS.personal,
  "other-leave": LEAVE_COLOURS.other,
  holiday: "#ca8a04",
  birthday: "#db2777",
  anniversary: "#7c3aed",
  probation: "#c2410c",
  contract: "#b91c1c",
  document: "#a16207",
  starter: "#15803d",
  leaver: "#475569",
  task: "#4f46e5",
  payroll: "#4d7c0f",
  "sick-case": LEAVE_COLOURS.sick,
};

/** A one-day item on the calendar. Start and end match so it lays out like leave. */
export type CalendarEvent = {
  id: string;
  kind: CalendarEventKind;
  startDate: string;
  endDate: string;
  /** Short text on the calendar: a person, or the item's own name. */
  label: string;
  title: string;
  detail: string;
  href: string;
};

/** The switch a leave request belongs to. */
export function leaveKind(category: string): CalendarLeaveKind {
  if (category === "VACATION") return "vacation";
  if (category === "SICK") return "sick";
  if (category === "PERSONAL") return "personal";
  return "other-leave";
}

/**
 * Every date in the range on which a yearly day falls, never before `date`
 * itself. 29 February falls on 28 February in other years.
 */
export function yearlyDatesInRange(date: string, from: string, to: string): string[] {
  const out: string[] = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) {
    const isLeapYear = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1;
    const monthDay = date.slice(5, 10) === "02-29" && !isLeapYear ? "02-28" : date.slice(5, 10);
    const day = `${year}-${monthDay}`;
    if (day >= from && day <= to && day >= date.slice(0, 10)) out.push(day);
  }
  return out;
}

type PersonDate = { id: string; name: string; date: string };

export function buildCalendarEvents(input: {
  from: string;
  to: string;
  /** `date` is the date of birth; only the day and month are passed on. */
  birthdays?: PersonDate[];
  /** `date` is the hire date. */
  anniversaries?: PersonDate[];
  starters?: PersonDate[];
  leavers?: PersonDate[];
  probations?: (PersonDate & { employeeId: string; positionTitle: string })[];
  contracts?: (PersonDate & { employeeId: string; positionTitle: string })[];
  /** HR only (people.manage). */
  documents?: (PersonDate & { title: string; detail: string; href: string })[];
  tasks?: (PersonDate & { employeeId: string; label: string; stage: string })[];
  payPeriod?: { id: string; name: string; date: string } | null;
  /** Sick leave case reminders (leave.medical.view holders only); overdue ones dated today. */
  sickCases?: { id: string; caseId: string; name: string; date: string; title: string; detail: string }[];
}): CalendarEvent[] {
  const { from, to } = input;
  const events: CalendarEvent[] = [];
  const add = (event: Omit<CalendarEvent, "startDate" | "endDate">, date: string) => {
    if (date < from || date > to) return;
    events.push({ ...event, startDate: date, endDate: date });
  };

  for (const person of input.birthdays ?? []) {
    for (const date of yearlyDatesInRange(person.date, from, to)) {
      add(
        {
          id: `birthday-${person.id}-${date}`,
          kind: "birthday",
          label: person.name,
          title: `${person.name}’s birthday`,
          detail: "Birthday",
          href: `/people/employees/${person.id}`,
        },
        date,
      );
    }
  }
  for (const person of input.anniversaries ?? []) {
    for (const date of yearlyDatesInRange(person.date, from, to)) {
      const years = Number(date.slice(0, 4)) - Number(person.date.slice(0, 4));
      if (years < 1) continue;
      add(
        {
          id: `anniversary-${person.id}-${date}`,
          kind: "anniversary",
          label: person.name,
          title: `${person.name}’s work anniversary`,
          detail: years === 1 ? "1 year" : `${years} years`,
          href: `/people/employees/${person.id}`,
        },
        date,
      );
    }
  }
  for (const person of input.starters ?? []) {
    add(
      {
        id: `starter-${person.id}`,
        kind: "starter",
        label: person.name,
        title: `${person.name} starts`,
        detail: "First day",
        href: `/people/employees/${person.id}`,
      },
      person.date,
    );
  }
  for (const person of input.leavers ?? []) {
    add(
      {
        id: `leaver-${person.id}`,
        kind: "leaver",
        label: person.name,
        title: `${person.name}’s last day`,
        detail: "Leaving",
        href: `/people/employees/${person.id}`,
      },
      person.date,
    );
  }
  for (const contract of input.probations ?? []) {
    add(
      {
        id: `probation-${contract.id}`,
        kind: "probation",
        label: contract.name,
        title: `${contract.name}’s probation ends`,
        detail: contract.positionTitle,
        href: `/people/employees/${contract.employeeId}/contracts/${contract.id}`,
      },
      contract.date,
    );
  }
  for (const contract of input.contracts ?? []) {
    add(
      {
        id: `contract-${contract.id}`,
        kind: "contract",
        label: contract.name,
        title: `${contract.name}’s contract ends`,
        detail: contract.positionTitle,
        href: `/people/employees/${contract.employeeId}/contracts/${contract.id}`,
      },
      contract.date,
    );
  }
  for (const document of input.documents ?? []) {
    add(
      {
        id: `document-${document.id}`,
        kind: "document",
        label: document.name,
        title: document.title,
        detail: document.detail,
        href: document.href,
      },
      document.date,
    );
  }
  for (const task of input.tasks ?? []) {
    add(
      {
        id: `task-${task.id}`,
        kind: "task",
        label: task.label,
        title: task.label,
        detail: `${task.stage} · ${task.name}`,
        href: `/people/employees/${task.employeeId}/lifecycle`,
      },
      task.date,
    );
  }
  if (input.payPeriod) {
    add(
      {
        id: `payroll-${input.payPeriod.id}`,
        kind: "payroll",
        label: "Pay period ends",
        title: `${input.payPeriod.name} pay period ends`,
        detail: "Calculate, approve and post the run",
        href: `/payroll/runs/${input.payPeriod.id}`,
      },
      input.payPeriod.date,
    );
  }

  for (const item of input.sickCases ?? []) {
    add(
      {
        id: item.id,
        kind: "sick-case",
        label: item.name,
        title: item.title,
        detail: item.detail,
        href: `/people/leave/sick-cases/${item.caseId}`,
      },
      item.date,
    );
  }

  return events.sort((a, b) =>
    a.startDate === b.startDate ? a.title.localeCompare(b.title) : a.startDate < b.startDate ? -1 : 1,
  );
}

// ---- Switches ----
// What is switched off is stored, so a kind added later starts switched on.
// A cookie lets the server draw the right calendar first time; it is scoped to
// the user so people sharing a browser keep their own choices.

export const CALENDAR_HIDDEN_COOKIE = "nx-calendar-hidden";
const COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 400;

export function parseHiddenCalendarKinds(raw: string | null | undefined, userId: string): CalendarKind[] {
  if (!raw || !userId) return [];
  try {
    const parsed = JSON.parse(raw) as { u?: unknown; off?: unknown } | null;
    if (!parsed || parsed.u !== userId || !Array.isArray(parsed.off)) return [];
    const off: unknown[] = parsed.off;
    return CALENDAR_KINDS.filter((kind) => off.includes(kind));
  } catch {
    return [];
  }
}

export function serializeHiddenCalendarKinds(userId: string, hidden: readonly CalendarKind[]): string {
  return JSON.stringify({ u: userId, off: CALENDAR_KINDS.filter((kind) => hidden.includes(kind)) });
}

/** Client only. */
export function writeHiddenCalendarKinds(userId: string, hidden: readonly CalendarKind[]): void {
  const value = encodeURIComponent(serializeHiddenCalendarKinds(userId, hidden));
  document.cookie = `${CALENDAR_HIDDEN_COOKIE}=${value}; path=/; max-age=${COOKIE_MAX_AGE_SEC}; SameSite=Lax`;
}
