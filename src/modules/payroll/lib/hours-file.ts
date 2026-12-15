/**
 * Pay engine: a month's hours from a spreadsheet. Two layouts are read:
 *
 * - **Grid** (the template): one row per person, "Employee number" and one
 *   column per day. A day column is headed with its date (2027-01-04 or
 *   04/01/2027) or the day of the month ("4", "Mon 4 Jan").
 * - **List**: one row per person per day, with "Employee number", "Date" and
 *   "Hours" columns.
 *
 * Either way, a person in the file gets the month as the file has it: a blank
 * or missing day is no hours. Pure: the caller matches people and checks
 * the days against their contracts.
 */
import { parseImportDate } from "@/src/modules/registry/lib/import-register";
import { monthDays } from "@/src/modules/payroll/lib/time-sheet-rules";

export const MAX_HOURS_ROWS = 5000;

export type HoursFilePerson = {
  number: string;
  /** First line (1-based, the heading is line 1) the person appears on. */
  line: number;
  days: Map<string, number>;
};

export type HoursFileRead = {
  layout: "grid" | "list";
  people: HoursFilePerson[];
  /** `number` names the person a line belongs to, when known. */
  errors: Array<{ line: number; message: string; number?: string }>;
};

const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const NUMBER_HEADINGS = new Set(["employee number", "employee no", "employee", "staff number", "file number", "number", "emp no"]);

/** Hours as typed: "7.5", "7,5", "7:30" (hours and minutes). Blank is 0; null when unreadable. */
export function parseHoursCell(raw: string): number | null {
  const value = raw.trim();
  if (value === "" || value === "-") return 0;
  const clock = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (clock) {
    const minutes = Number(clock[2]);
    return minutes < 60 ? Number(clock[1]) + minutes / 60 : null;
  }
  const number = Number(value.replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

/** A day column's heading → its date in the month, or null when it is not a day. */
export function dayFromHeading(heading: string, periodKey: string): string | null | "OTHER_MONTH" {
  const text = heading.trim();
  if (!text) return null;
  const asDate = parseImportDate(text);
  if (asDate) return asDate.startsWith(`${periodKey}-`) ? asDate : "OTHER_MONTH";
  const day = /(?:^|\D)(\d{1,2})(?:\D|$)/.exec(text);
  if (!day || /[a-z]{4,}/i.test(text.replace(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi, ""))) return null;
  const date = `${periodKey}-${day[1]!.padStart(2, "0")}`;
  return monthDays(periodKey).includes(date) ? date : null;
}

export function readHoursTable(table: readonly string[][], periodKey: string): HoursFileRead {
  const errors: HoursFileRead["errors"] = [];
  const header = table[0] ?? [];
  const headings = header.map(plain);
  const numberAt = headings.findIndex((heading) => NUMBER_HEADINGS.has(heading));
  if (numberAt < 0) {
    return { layout: "grid", people: [], errors: [{ line: 1, message: 'The heading row needs an "Employee number" column.' }] };
  }
  if (table.length - 1 > MAX_HOURS_ROWS) {
    return { layout: "grid", people: [], errors: [{ line: 1, message: `Upload at most ${MAX_HOURS_ROWS} rows at a time.` }] };
  }
  const dateAt = headings.findIndex((heading) => heading === "date" || heading === "day");
  const hoursAt = headings.findIndex((heading) => heading === "hours" || heading === "hours worked");
  const people = new Map<string, HoursFilePerson>();
  const personFor = (number: string, line: number) => {
    const key = number.toLowerCase();
    const found = people.get(key) ?? { number, line, days: new Map<string, number>() };
    people.set(key, found);
    return found;
  };
  const setHours = (person: HoursFilePerson, date: string, raw: string, line: number) => {
    const hours = parseHoursCell(raw);
    if (hours == null) {
      errors.push({ line, message: `"${raw}" is not a number of hours.`, number: person.number });
      return;
    }
    if (person.days.has(date) && person.days.get(date) !== hours) {
      errors.push({ line, message: `${person.number} has ${date} more than once.`, number: person.number });
      return;
    }
    person.days.set(date, hours);
  };

  if (dateAt >= 0 && hoursAt >= 0) {
    for (let index = 1; index < table.length; index += 1) {
      const row = table[index]!;
      const line = index + 1;
      const number = (row[numberAt] ?? "").trim();
      if (!number && row.every((cell) => !cell.trim())) continue;
      if (!number) {
        errors.push({ line, message: "No employee number." });
        continue;
      }
      const date = parseImportDate(row[dateAt] ?? "");
      if (!date) {
        errors.push({ line, message: `"${row[dateAt] ?? ""}" is not a date. Use DD/MM/YYYY or YYYY-MM-DD.`, number });
        continue;
      }
      if (!date.startsWith(`${periodKey}-`)) {
        errors.push({ line, message: `${date} is not in this month.`, number });
        continue;
      }
      setHours(personFor(number, line), date, row[hoursAt] ?? "", line);
    }
    return { layout: "list", people: [...people.values()], errors };
  }

  const dayColumns: Array<{ at: number; date: string }> = [];
  header.forEach((heading, at) => {
    if (at === numberAt) return;
    const date = dayFromHeading(heading, periodKey);
    if (date === "OTHER_MONTH") errors.push({ line: 1, message: `The column "${heading}" is a day in another month.` });
    else if (date) dayColumns.push({ at, date });
  });
  if (dayColumns.length === 0) {
    return { layout: "grid", people: [], errors: [...errors, { line: 1, message: "No day columns were found. Use the template, or Date and Hours columns." }] };
  }
  const seen = new Set<string>();
  for (const column of dayColumns) {
    if (seen.has(column.date)) errors.push({ line: 1, message: `${column.date} has two columns.` });
    seen.add(column.date);
  }
  for (let index = 1; index < table.length; index += 1) {
    const row = table[index]!;
    const line = index + 1;
    const number = (row[numberAt] ?? "").trim();
    if (!number) {
      if (dayColumns.some((column) => (row[column.at] ?? "").trim() !== "")) errors.push({ line, message: "Hours with no employee number." });
      continue;
    }
    if (people.has(number.toLowerCase())) {
      errors.push({ line, message: `${number} is on more than one row.`, number });
      continue;
    }
    const person = personFor(number, line);
    for (const column of dayColumns) setHours(person, column.date, row[column.at] ?? "", line);
  }
  return { layout: "grid", people: [...people.values()], errors };
}
