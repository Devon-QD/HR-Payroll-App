/**
 * Small celebrations: what may be marked and when. Never pay amounts, leave
 * not taken, speed of approvals, or one person against another. Pure and
 * client-safe.
 */
export const CELEBRATIONS_SETTING_CODE = "ui.celebrations";

/** The organisation's switch. On until someone turns it off. */
export function parseCelebrations(value: unknown): boolean {
  return !(value && typeof value === "object" && !Array.isArray(value) && (value as { enabled?: unknown }).enabled === false);
}

const DAY = 86_400_000;
/** A work anniversary stays on the person's own page this long, in case they are away on the day. */
export const ANNIVERSARY_DAYS = 7;

/** Whole years with the organisation, on the day and the six days after. Both ISO dates. */
export function workAnniversary(hireDate: string, today: string): { years: number; date: string } | null {
  const [hireYear, month, day] = hireDate.slice(0, 10).split("-").map(Number) as [number, number, number];
  const thisYear = Number(today.slice(0, 4));
  // Last year too: an anniversary on 30 December still shows on 2 January.
  for (const year of [thisYear, thisYear - 1]) {
    const lastOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const date = new Date(Date.UTC(year, month - 1, Math.min(day, lastOfMonth))).toISOString().slice(0, 10);
    const since = (Date.parse(today) - Date.parse(date)) / DAY;
    if (since >= 0 && since < ANNIVERSARY_DAYS && year > hireYear) return { years: year - hireYear, date };
  }
  return null;
}

/**
 * How many finished months in a row, newest first, needed no correction run.
 * Months not finished yet are passed over at the start; a missing month ends
 * the count. One line for the team, and nothing is said when it restarts.
 */
export function cleanMonths(months: readonly { key: string; finished: boolean; runs: readonly { runKind: string; period: { periodKey: string } }[] }[]): number {
  const byMonth = new Map<string, { finished: boolean; corrected: boolean }>();
  for (const month of months) {
    const key = month.key.slice(0, 7);
    const seen = byMonth.get(key);
    byMonth.set(key, {
      finished: month.finished && (seen?.finished ?? true),
      corrected: month.runs.some((run) => run.runKind === "CORRECTION") || (seen?.corrected ?? false),
    });
  }
  const ordered = [...byMonth].sort(([a], [b]) => b.localeCompare(a));
  let start = 0;
  while (start < ordered.length && !ordered[start]![1].finished && !ordered[start]![1].corrected) start += 1;
  let count = 0;
  let expected: string | null = null;
  for (const [key, month] of ordered.slice(start)) {
    if (!month.finished || month.corrected || (expected && key !== expected)) break;
    count += 1;
    const [year, number] = key.split("-").map(Number) as [number, number];
    expected = number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, "0")}`;
  }
  return count;
}

/** Fewer people than this and a group figure could point at someone. */
export const SMALLEST_GROUP = 5;

/** "18 of 20 files are complete", or null for a group too small to give a figure for. */
export function filesInOrder(complete: number, total: number): string | null {
  if (total < SMALLEST_GROUP) return null;
  return complete === total ? `All ${total} employee files are complete` : `${complete} of ${total} employee files are complete`;
}

export const THANKS_MAX = 300;
/** Enough for anyone, and a stop for a stuck key. */
export const THANKS_PER_DAY = 20;

export function readThanks(raw: string): { ok: true; message: string } | { ok: false; message: string } {
  const message = raw.trim();
  if (message.length < 2) return { ok: false, message: "Write a few words first." };
  if (message.length > THANKS_MAX) return { ok: false, message: `Keep it to ${THANKS_MAX} characters.` };
  return { ok: true, message };
}

/** "Payroll", "Payroll and ICT", "Payroll, ICT and HR". */
export function listNames(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
