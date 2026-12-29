import { monthlyDueDate, td4DueOn } from "@/src/modules/payroll/lib/pay-rules";

/** Pure parts of the Reports page: what is due, what comes first, and finding one by name. */

export type HubReport = { id: string; title: string; description: string; href: string; category: string };

/** The ones people open most, first in each column. The rest are behind "All". */
export const FIRST_REPORTS: readonly string[] = [
  "leave-register",
  "leave-balances",
  "starters-leavers",
  "contract-expiry",
  "missing-documents",
  "monthly-payroll",
  "nis-monthly-return",
  "td4-annual-return",
  "payroll-journal",
  "year-end",
  "asset-register",
  "resource-spending",
  "stock-consumption",
  "asset-lifetimes",
  "asset-warranty",
  "asset-outstanding-returns",
];
export const COLUMN_SIZE = 5;

/** "NIS monthly return (NI 184 / NI 187)" is "NIS monthly return" in a short list. */
export function shortReportTitle(title: string): string {
  return title.replace(/\s*\([^)]*\)$/, "");
}

/** The usual ones first, then the rest in their own order. */
export function firstReports<T extends { id: string }>(reports: readonly T[]): T[] {
  const place = (id: string) => (FIRST_REPORTS.includes(id) ? FIRST_REPORTS.indexOf(id) : FIRST_REPORTS.length);
  return [...reports].sort((a, b) => place(a.id) - place(b.id));
}

/** Every typed word must be somewhere in the name, what it says it is for, or its group. Names win. */
export function findReports<T extends { title: string; description: string; category: string }>(
  reports: readonly T[],
  typed: string,
  groupName: (category: string) => string,
): T[] {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...reports];
  const inTitle = (report: T) => words.every((word) => report.title.toLowerCase().includes(word));
  return reports
    .filter((report) => {
      const text = `${report.title} ${report.description} ${groupName(report.category)}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)));
}

const TD4_AHEAD_DAYS = 90;
const DAY = 86_400_000;

function dayMonth(iso: string, today: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: iso.slice(0, 4) === today.slice(0, 4) || Date.parse(iso) - Date.parse(today) < 200 * DAY ? undefined : "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T12:00:00Z`));
}

/** The filings coming up, each on the day set in Pay rules: "December · due 15 January". */
export function reportsDueSoon(today: string, rules: { filingDueDay?: number; td4Due?: string }): { reportId: string; detail: string }[] {
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const due: { reportId: string; detail: string }[] = [];
  for (const delta of [-1, 0]) {
    const period = new Date(Date.UTC(year, month - 1 + delta, 1));
    const date = monthlyDueDate(period.toISOString().slice(0, 7), rules.filingDueDay);
    if (!date || date < today) continue;
    const name = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(period);
    const detail = `${name} · due ${dayMonth(date, today)}`;
    due.push({ reportId: "nis-monthly-return", detail }, { reportId: "statutory-remittance-kit", detail });
    break;
  }
  const income = [year - 1, year].find((one) => td4DueOn(one, rules.td4Due) >= today);
  if (income !== undefined) {
    const date = td4DueOn(income, rules.td4Due);
    if (Date.parse(date) - Date.parse(today) <= TD4_AHEAD_DAYS * DAY) {
      due.push({ reportId: "td4-annual-return", detail: `${income} · due ${dayMonth(date, today)}` });
    }
  }
  return due;
}

/** "Opened yesterday", "Opened 18 December". Both days as the organisation counts them. */
export function openedLabel(openedOn: string | null, today: string): string {
  if (!openedOn) return "Not opened yet";
  const days = Math.round((Date.parse(today) - Date.parse(openedOn)) / DAY);
  if (days <= 0) return "Opened today";
  if (days === 1) return "Opened yesterday";
  return `Opened ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: openedOn.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric", timeZone: "UTC" }).format(new Date(`${openedOn}T12:00:00Z`))}`;
}
