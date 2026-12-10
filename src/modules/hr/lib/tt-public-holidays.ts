/**
 * Trinidad and Tobago public holidays for a year (owner request, 10 Dec 2026:
 * "a very efficient way of adding all holidays for the year").
 *
 * Fixed-date and Easter-based holidays are worked out here. Eid-ul-Fitr and
 * Divali follow the moon and are announced each year, so they come back with
 * `needsDate: true` for HR to fill in. A holiday that falls on a Sunday is
 * kept on the following weekday that is not already a holiday ("observed"),
 * the way the Public Holidays and Festivals Act moves it.
 *
 * Pure and client-safe.
 */

export type PresetHoliday = {
  /** Stable key for form rows. */
  key: string;
  name: string;
  /** YYYY-MM-DD, or "" when HR must enter the date (needsDate). */
  date: string;
  needsDate: boolean;
  /** Short note shown under the row (e.g. moved from Sunday). */
  note?: string;
};

function iso(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function weekday(isoDate: string): number {
  return new Date(`${isoDate}T00:00:00.000Z`).getUTCDay();
}

/** Gregorian Easter Sunday (Anonymous / Meeus algorithm). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

const longDate = new Intl.DateTimeFormat("en-TT", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function ttPublicHolidays(year: number): PresetHoliday[] {
  const easter = easterSunday(year);
  const dated: { key: string; name: string; date: string }[] = [
    { key: "new-year", name: "New Year’s Day", date: iso(year, 1, 1) },
    { key: "baptist", name: "Spiritual Baptist Liberation Day", date: iso(year, 3, 30) },
    { key: "good-friday", name: "Good Friday", date: addDays(easter, -2) },
    { key: "easter-monday", name: "Easter Monday", date: addDays(easter, 1) },
    { key: "indian-arrival", name: "Indian Arrival Day", date: iso(year, 5, 30) },
    { key: "corpus-christi", name: "Corpus Christi", date: addDays(easter, 60) },
    { key: "labour", name: "Labour Day", date: iso(year, 6, 19) },
    { key: "emancipation", name: "Emancipation Day", date: iso(year, 8, 1) },
    { key: "independence", name: "Independence Day", date: iso(year, 8, 31) },
    { key: "republic", name: "Republic Day", date: iso(year, 9, 24) },
    { key: "christmas", name: "Christmas Day", date: iso(year, 12, 25) },
    { key: "boxing", name: "Boxing Day", date: iso(year, 12, 26) },
  ];

  const taken = new Set(dated.map((h) => h.date));
  const result: PresetHoliday[] = dated.map((holiday) => {
    if (weekday(holiday.date) !== 0) {
      return { ...holiday, needsDate: false };
    }
    // Sunday: observed on the next weekday that is not already a holiday.
    let observed = addDays(holiday.date, 1);
    while (taken.has(observed) || weekday(observed) === 0 || weekday(observed) === 6) {
      observed = addDays(observed, 1);
    }
    taken.add(observed);
    return {
      ...holiday,
      date: observed,
      needsDate: false,
      note: `Falls on ${longDate.format(new Date(`${holiday.date}T00:00:00.000Z`))}, so it moves to the next working day`,
    };
  });

  result.push(
    { key: "eid", name: "Eid-ul-Fitr", date: "", needsDate: true, note: "Date set by the moon; announced each year" },
    { key: "divali", name: "Divali", date: "", needsDate: true, note: "Date set by the moon; announced each year" },
  );

  return result.sort((a, b) => {
    if (!a.date || !b.date) return a.date ? -1 : b.date ? 1 : 0;
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });
}

export type HolidayRecordLike = {
  id: string;
  holidayDate: string;
  name: string;
  isRecurring: boolean;
};

export type YearHoliday = {
  id: string;
  /** The date it lands on in this year. */
  date: string;
  name: string;
  isRecurring: boolean;
};

/** Active holiday records that land in `year` (recurring ones moved into it). */
export function holidaysInYear(records: HolidayRecordLike[], year: number): YearHoliday[] {
  const out: YearHoliday[] = [];
  for (const record of records) {
    if (record.isRecurring) {
      const date = `${year}${record.holidayDate.slice(4)}`;
      // 29 Feb only exists in leap years.
      if (new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date) continue;
      out.push({ id: record.id, date, name: record.name, isRecurring: true });
    } else if (record.holidayDate.startsWith(`${year}-`)) {
      out.push({ id: record.id, date: record.holidayDate, name: record.name, isRecurring: false });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name)));
}

/** Lower-case letters only, so "New Year's Day" matches "New Year’s Day". */
export function holidayNameKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z]/g, "");
}

/**
 * The holiday already on the calendar that covers a preset: one with the same
 * name anywhere in the year (HR may have used another date), or any holiday
 * on the same date (that day is already off). Null when it still needs adding.
 */
export function presetMatch(preset: PresetHoliday, existing: YearHoliday[]): YearHoliday | null {
  const key = holidayNameKey(preset.name);
  return (
    existing.find((h) => holidayNameKey(h.name) === key) ??
    (preset.date ? existing.find((h) => h.date === preset.date) : undefined) ??
    null
  );
}

export type ParsedLine = { date: string; name: string } | { error: string };

/** "2027-02-08 Carnival Monday" or "08/02/2027 Carnival Monday" (day first). */
export function parseHolidayLine(line: string): ParsedLine | null {
  const text = line.trim();
  if (!text) return null;
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[\s,;:–-]+(.+)$/);
  let year: number, month: number, day: number;
  if (match) {
    [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    match = text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})[\s,;:–-]+(.+)$/);
    if (!match) return { error: `“${text}”: start the line with a date` };
    [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const check = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== date) {
    return { error: `“${text}”: that date doesn’t exist` };
  }
  const name = match[4].trim();
  if (name.length < 2) return { error: `“${text}”: add the holiday’s name` };
  return { date, name };
}
