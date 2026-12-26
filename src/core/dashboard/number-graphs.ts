/**
 * What the graphs on Home's number cards show, worked out from plain rows.
 * Each graph has spots: pointing at one puts its figure and sentence on the
 * card. Kept free of Prisma and React so it can be unit-tested.
 */
import { addDaysIso, grossSentence, joinNames, type SpotlightTone } from "@/src/core/dashboard/spotlight-model";

export type GraphSpot = { value: string; note: string; tone?: SpotlightTone };

type GraphBase = {
  /** The whole graph in words, for a screen reader. */
  words: string;
  /** One for each month, day, person or dot drawn, in order. */
  spots: GraphSpot[];
};

export type StepsGraph = GraphBase & {
  kind: "steps";
  /** `level` is the height of the line, 0 to 1; `change` is against the point before. */
  points: { label: string; level: number; change: number }[];
};
export type ColumnsGraph = GraphBase & {
  kind: "columns";
  /** `share` of the highest, 0 to 1. */
  bars: { label: string; share: number; amount: string }[];
};
export type WeekGraph = GraphBase & {
  kind: "week";
  /** `colours`: the leave colour of each person away, one for each of `count`. */
  days: { label: string; count: number; colours: string[]; when: "past" | "today" | "later" }[];
};
export type WaitingGraph = GraphBase & {
  kind: "waiting";
  people: { employeeId: string; name: string; when: string; detail: string; photoUrl?: string | null }[];
  /** Waiting beyond the portraits shown. */
  more: number;
};
export type TimelineGraph = GraphBase & {
  kind: "timeline";
  /** Where today falls, 0 to 1. Above 0 when somebody is past their date. */
  today: number;
  dots: { at: number; row: number; count: number; state: "late" | "soon" | "later" }[];
};
export type NumberGraph = StepsGraph | ColumnsGraph | WeekGraph | WaitingGraph | TimelineGraph;

const DAY_MS = 86_400_000;
export const TIMELINE_DAYS = 90;
/** Room on the left for people past their date; older ones wait at the edge. */
const LATE_DAYS = 25;
/** Dots nearer than this would touch on the narrowest card, so they stack. */
const DOT_DAYS = 12;
const DOT_ROWS = 4;
const PORTRAITS = 3;

const people = (count: number) => (count === 1 ? "1 person" : `${count} people`);

/** "December 2026" as "Dec 2026"; any other period name stays as it is. */
export function shortPeriodName(name: string): string {
  return name.replace(
    /^(January|February|March|April|May|June|July|August|September|October|November|December)(?= \d{4}$)/,
    (month) => month.slice(0, 3),
  );
}

/** Staff month by month. Null when there is nothing to compare. */
export function headcountGraph(
  months: { label: string; value: number }[],
  /** Already on the list, with a first day still to come. */
  startingLater: number,
): StepsGraph | null {
  const values = months.map((month) => month.value);
  const high = Math.max(...values);
  if (months.length < 2 || high <= 0) return null;
  const low = Math.min(...values);
  // A tenth of the staff fills the height at least, so one person more is not a cliff.
  const span = Math.max(high - low, Math.ceil(high / 10), 1);
  const later = startingLater > 0 ? ` ${people(startingLater)} ${startingLater === 1 ? "starts" : "start"} later.` : "";
  return {
    kind: "steps",
    words: `Staff at the end of each month: ${months.map((month) => `${month.label} ${month.value.toLocaleString("en-TT")}`).join(", ")}`,
    points: months.map((month, index) => ({
      label: month.label.slice(0, 3),
      level: 0.3 + 0.6 * ((month.value - low) / span),
      change: index === 0 ? 0 : month.value - values[index - 1]!,
    })),
    spots: months.map((month, index) => {
      const change = index === 0 ? null : month.value - values[index - 1]!;
      const moved =
        change === null ? "" : change === 0 ? ", no change" : `, ${Math.abs(change)} ${change > 0 ? "more" : "fewer"}`;
      const last = index === months.length - 1;
      return {
        value: month.value.toLocaleString("en-TT"),
        note: last ? `On staff today${moved}.${later}` : `At the end of ${month.label}${moved}.`,
      };
    }),
  };
}

/** Gross pay of the last posted periods, oldest first. The first may be there only to compare with. */
export function payrollGraph(posted: { label: string; month: string | null; gross: number }[], show: number): ColumnsGraph | null {
  const from = Math.max(0, posted.length - show);
  const shown = posted.slice(from);
  const high = Math.max(...shown.map((period) => period.gross));
  if (shown.length < 2 || high <= 0) return null;
  const compact = new Intl.NumberFormat("en-TT", { notation: "compact", maximumSignificantDigits: 3 });
  return {
    kind: "columns",
    words: `Gross pay of the last posted pay periods: ${shown.map((period) => `${period.label} ${Math.round(period.gross).toLocaleString("en-TT")}`).join(", ")}`,
    bars: shown.map((period) => ({
      label: period.month ?? "",
      share: Math.max(0, period.gross / high),
      amount: compact.format(period.gross),
    })),
    spots: shown.map((period, index) => ({
      value: shortPeriodName(period.label),
      note: `${grossSentence(period, posted[from + index - 1])}.`,
    })),
  };
}

export type LeaveSpan = {
  employeeId: string;
  name: string;
  startDate: string;
  endDate: string;
  /** The type of leave, by name, and its shared colour. */
  leaveType: string;
  colour: string;
};

/** Everyone away on `day`, once each, people on the same kind of leave together. */
function awayOn(leave: LeaveSpan[], day: string): LeaveSpan[] {
  const people = new Map(
    leave.filter((row) => row.startDate <= day && row.endDate >= day).map((row) => [row.employeeId, row]),
  );
  return [...people.values()].sort((a, b) => a.leaveType.localeCompare(b.leaveType));
}

/** How many people have approved leave in the seven days from `weekStart`. */
export function awayInWeek(leave: LeaveSpan[], weekStart: string): number {
  const weekEnd = addDaysIso(weekStart, 6);
  return new Set(
    leave.filter((row) => row.startDate <= weekEnd && row.endDate >= weekStart).map((row) => row.employeeId),
  ).size;
}

/** The week from Monday, a dot for each person away. */
export function leaveWeekGraph(leave: LeaveSpan[], weekStart: string, today: string): WeekGraph {
  const days = [0, 1, 2, 3, 4, 5, 6].map((offset) => {
    const date = addDaysIso(weekStart, offset);
    const at = new Date(`${date}T12:00:00Z`);
    return {
      date,
      label: new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(at),
      full: new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(at),
      people: awayOn(leave, date),
    };
  });
  return {
    kind: "week",
    words: `People on approved leave each day this week: ${days.map((day) => `${day.label} ${day.people.length}`).join(", ")}`,
    days: days.map((day) => ({
      label: day.label,
      count: day.people.length,
      colours: day.people.map((person) => person.colour),
      when: day.date === today ? "today" : day.date > today ? "later" : "past",
    })),
    spots: days.map((day) => {
      const when = day.date === today ? "Today" : day.full;
      return {
        value: String(day.people.length),
        // The words behind the colours of the dots.
        note:
          day.people.length === 0
            ? `${when}: nobody away.`
            : `${when}: ${joinNames(day.people.map((person) => person.name))}. ${joinNames([...new Set(day.people.map((person) => person.leaveType))])}.`,
      };
    }),
  };
}

/** Who is waiting for leave: a few portraits, the longest wait first. */
export function leaveWaitingGraph(
  waiting: { employeeId: string; name: string; when: string; detail: string; photoUrl?: string | null }[],
  total: number,
): WaitingGraph | null {
  if (waiting.length === 0) return null;
  const shown = waiting.slice(0, PORTRAITS);
  const more = Math.max(0, total - shown.length);
  return {
    kind: "waiting",
    words: `Waiting for a decision: ${shown.map((row) => `${row.name} ${row.when}`).join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
    people: shown,
    more,
    spots: shown.map((row) => ({ value: String(total), note: `${row.name}, ${row.when}. ${row.detail}.` })),
  };
}

/**
 * One dot for each person by days from today, up to 90. People past their
 * date sit before today. Close dates stack, and what does not fit in a stack
 * becomes a number on its top dot.
 */
export function timelineGraph(input: {
  rows: { name: string; days: number }[];
  /** Within this many days counts as soon. */
  soonDays: number;
  /** "Probations", "Contracts": what the dots are. */
  what: string;
  /** "'s probation ends" / "their probation ends" makes the sentence. */
  ending: string;
  late: string;
}): TimelineGraph | null {
  const rows = input.rows.filter((row) => row.days <= TIMELINE_DAYS).sort((a, b) => a.days - b.days);
  if (rows.length === 0) return null;
  const from = rows[0]!.days < 0 ? -LATE_DAYS : 0;
  const at = (days: number) => (Math.max(from, days) - from) / (TIMELINE_DAYS - from);
  const placed: { days: number; row: number; people: { name: string; days: number }[] }[] = [];
  for (const person of rows) {
    const days = Math.max(from, person.days);
    const isLate = person.days < 0;
    // The two sides of today never share a stack, and the late side is one dot wide or so.
    const near = placed.filter(
      (dot) => dot.people[0]!.days < 0 === isLate && (isLate || Math.abs(dot.days - days) < DOT_DAYS),
    );
    let row = 0;
    while (near.some((dot) => dot.row === row)) row += 1;
    if (row < DOT_ROWS) {
      placed.push({ days, row, people: [person] });
      continue;
    }
    // Full: join the closest dot, the topmost first.
    const host = near.sort((a, b) => Math.abs(a.days - days) - Math.abs(b.days - days) || b.row - a.row)[0]!;
    host.people.push(person);
  }
  return {
    kind: "timeline",
    today: at(0),
    words: `${input.what}: ${rows.map((row) => `${row.name} ${daysWords(row.days)}`).join(", ")}`,
    dots: placed.map((dot) => {
      const days = dot.people[0]!.days;
      return {
        at: at(dot.days),
        row: dot.row,
        count: dot.people.length,
        state: days < 0 ? "late" : days <= input.soonDays ? "soon" : "later",
      };
    }),
    spots: placed.map((dot) => {
      const first = dot.people[0]!;
      const late = first.days < 0;
      const soon = first.days <= input.soonDays;
      const names = joinNames(dot.people.map((person) => person.name));
      return {
        value: daysWords(first.days),
        note: `${names}: ${late ? input.late : input.ending}.`,
        tone: late ? "danger" : soon ? "warning" : "default",
      };
    }),
  };
}

/** "18 days late", "Today", "5 days left". */
export function daysWords(days: number): string {
  if (days === 0) return "Today";
  const count = Math.abs(days);
  return `${count} ${count === 1 ? "day" : "days"} ${days < 0 ? "late" : "left"}`;
}

export function daysFrom(today: string, date: string): number {
  return Math.round((Date.parse(date.slice(0, 10)) - Date.parse(today)) / DAY_MS);
}
