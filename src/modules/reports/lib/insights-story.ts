/**
 * People and payroll insights: the period choice, the key figures with their
 * year-earlier comparison, and the few plain sentences that say what stands
 * out. Pure and client-safe, so the page, the print view and the Excel file
 * all read the same numbers the same way.
 */

import type { MonthKey } from "@/src/modules/reports/lib/insights-math";

/** "November 2026" */
const longMonth = (key: MonthKey) => {
  const [y, m] = key.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
};

export type InsightPeriod = "12m" | "ytd" | "last-year";

export const INSIGHT_PERIODS: ReadonlyArray<{ id: InsightPeriod; label: string }> = [
  { id: "12m", label: "Last 12 months" },
  { id: "ytd", label: "This year" },
  { id: "last-year", label: "Last year" },
];

export function parseInsightPeriod(value: unknown): InsightPeriod {
  return value === "ytd" || value === "last-year" ? value : "12m";
}

/** Noon UTC on an ISO date, so the UTC date never slips a day. */
const atNoon = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

/**
 * The period a choice covers: the day it ends and how many months it spans.
 * `today` is the business date (Trinidad), as an ISO date.
 */
export function periodWindow(period: InsightPeriod, today: string): { end: Date; months: number } {
  const [year, month] = today.split("-").map(Number) as [number, number];
  if (period === "ytd") return { end: atNoon(today), months: month };
  if (period === "last-year") return { end: atNoon(`${year - 1}-12-31`), months: 12 };
  return { end: atNoon(today), months: 12 };
}

/** The same day a year earlier (29 February becomes 28 February). */
export function yearEarlier(date: Date): Date {
  const y = date.getUTCFullYear() - 1;
  const m = date.getUTCMonth();
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(date.getUTCDate(), lastDay), 12));
}

/** "Jan 2026 to Dec 2026" */
export function periodLabel(months: readonly MonthKey[]): string {
  const long = (key: MonthKey) => {
    const [y, m] = key.split("-").map(Number) as [number, number];
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  };
  if (months.length === 0) return "";
  return months.length === 1 ? long(months[0]!) : `${long(months[0]!)} to ${long(months[months.length - 1]!)}`;
}

/** What the key figures are worked out from (a slice of Insights). */
export type InsightFacts = {
  months: MonthKey[];
  people: {
    headcountNow: number;
    headcountByMonth: number[];
    startersByMonth: number[];
    leaversByMonth: number[];
    turnoverPercent: number;
    leaversInPeriod: number;
    firstYearLeavers: number;
    averageServiceYears: number | null;
  };
  leave: { daysByMonth: number[] };
  payroll: { grossByMonth: number[]; totalGross: number } | null;
  expenses: { totalPaid: number } | null;
};

export type FigureFormat = "count" | "percent" | "money" | "days" | "years";

export type KeyFigure = {
  id: string;
  label: string;
  value: number | null;
  previous: number | null;
  format: FigureFormat;
  /** Which way is good; null when neither is. */
  better: "up" | "down" | null;
  /** One line: how it is worked out. */
  definition: string;
  /** Monthly values behind it, for a small trend line. */
  trend?: number[];
  /** A figure about today only (no history is kept), so there is no year-earlier figure. */
  today?: boolean;
};

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

function averageHeadcount(facts: InsightFacts): number {
  const usable = facts.people.headcountByMonth.filter((value) => value > 0);
  return usable.length ? sum(usable) / usable.length : 0;
}

function firstYearShare(facts: InsightFacts): number | null {
  const { leaversInPeriod, firstYearLeavers } = facts.people;
  return leaversInPeriod > 0 ? round((firstYearLeavers / leaversInPeriod) * 100, 1) : null;
}

function leavePerPerson(facts: InsightFacts): number | null {
  const average = averageHeadcount(facts);
  return average > 0 ? round(sum(facts.leave.daysByMonth) / average, 1) : null;
}

function averageMonthlyPay(facts: InsightFacts): number | null {
  if (!facts.payroll) return null;
  const paid = facts.payroll.grossByMonth.filter((value) => value > 0);
  return paid.length ? round(sum(paid) / paid.length, 2) : null;
}

/**
 * Every key figure, with the same period a year earlier beside it. Payroll
 * and expense figures appear only when the viewer may see them.
 */
export function keyFigures(current: InsightFacts, previous: InsightFacts | null): KeyFigure[] {
  const pick = <T,>(read: (facts: InsightFacts) => T): [T, T | null] => [read(current), previous ? read(previous) : null];
  const figure = (
    id: string,
    label: string,
    [value, before]: [number | null, number | null],
    format: FigureFormat,
    better: KeyFigure["better"],
    definition: string,
    trend?: number[],
  ): KeyFigure => ({ id, label, value, previous: before, format, better, definition, trend });

  const figures: KeyFigure[] = [
    figure("headcount", "Headcount", pick((f) => f.people.headcountNow), "count", null, "Staff employed at the end of the period. Board members are not counted.", current.people.headcountByMonth),
    figure("starters", "Starters", pick((f) => sum(f.people.startersByMonth)), "count", null, "People whose employment started in the period.", current.people.startersByMonth),
    figure("leavers", "Leavers", pick((f) => f.people.leaversInPeriod), "count", "down", "People whose employment ended in the period.", current.people.leaversByMonth),
    figure("turnover", "Turnover", pick((f) => f.people.turnoverPercent), "percent", "down", "Leavers ÷ average headcount over the period."),
    figure("first-year", "Left in their first year", pick(firstYearShare), "percent", "down", "Share of leavers who left less than a year after they started."),
    figure("service", "Average length of service", pick((f) => f.people.averageServiceYears), "years", null, "Average time since each current staff member started."),
    figure("leave-per-person", "Leave days per person", pick(leavePerPerson), "days", null, "Approved leave days taken ÷ average headcount.", current.leave.daysByMonth),
  ];
  if (current.payroll) {
    figures.push(
      figure("gross", "Payroll cost (gross)", pick((f) => f.payroll?.totalGross ?? null), "money", null, "Gross pay on posted regular pay runs. Totals only.", current.payroll.grossByMonth),
      figure("monthly-gross", "Average month's payroll", pick(averageMonthlyPay), "money", null, "Gross pay ÷ the months with a posted pay run."),
    );
  }
  if (current.expenses) {
    figures.push(figure("expenses", "Expenses paid", pick((f) => f.expenses?.totalPaid ?? null), "money", null, "Expense claims paid in the period."));
  }
  return figures;
}

const money = (value: number) =>
  Math.abs(value) >= 1_000_000
    ? `$${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`
    : `$${Math.round(value).toLocaleString("en-US")}`;

/** A figure written for people: "42", "8.5%", "$12,400", "3.2 days", "4.1 years". */
export function formatFigure(value: number | null, format: FigureFormat): string {
  if (value == null) return "—";
  switch (format) {
    case "percent":
      return `${value.toFixed(1)}%`;
    case "money":
      return money(value);
    case "days":
      return `${value.toFixed(1)} days`;
    case "years":
      return `${value.toFixed(1)} years`;
    default:
      return Math.round(value).toLocaleString("en-US");
  }
}

export type FigureChange = {
  direction: "up" | "down" | "same";
  /** "+3", "−1.2 pts", "+6%"; empty when there is nothing to compare. */
  text: string;
  /** Good, bad, or neither, by the figure's own sense of better. */
  tone: "good" | "bad" | "neutral";
  /** Plain words for screen readers and the Excel file. */
  words: string;
};

/**
 * How a figure moved since a year earlier. Counts and days change by amount,
 * percentages by points, money by percent.
 */
export function figureChange(figure: KeyFigure): FigureChange | null {
  const { value, previous, format, better } = figure;
  if (value == null || previous == null) return null;
  const difference = value - previous;
  const precision = format === "count" ? 0 : format === "money" ? 2 : 1;
  const direction = Math.abs(difference) < 0.5 * 10 ** -precision ? "same" : difference > 0 ? "up" : "down";
  const sign = difference > 0 ? "+" : "−";
  let text: string;
  if (direction === "same") text = "No change";
  else if (format === "money") {
    text = previous > 0 ? `${sign}${Math.abs(Math.round((difference / previous) * 100))}%` : `${sign}${money(Math.abs(difference))}`;
  } else if (format === "percent") text = `${sign}${Math.abs(difference).toFixed(1)} pts`;
  else if (format === "count") text = `${sign}${Math.abs(Math.round(difference))}`;
  else text = `${sign}${Math.abs(difference).toFixed(1)}`;
  const tone =
    direction === "same" || better == null ? "neutral" : (direction === better) ? "good" : "bad";
  const words =
    direction === "same"
      ? "the same as a year earlier"
      : `${direction} from ${formatFigure(previous, format)} a year earlier`;
  return { direction, text, tone, words };
}

export type Headline = { text: string; tone: "good" | "bad" | "neutral" };

/**
 * At most three plain sentences on what stands out, most important first.
 * Says nothing it cannot back with a figure on the page.
 */
export function insightHeadlines(current: InsightFacts, previous: InsightFacts | null): Headline[] {
  const figures = keyFigures(current, previous);
  const byId = new Map(figures.map((figure) => [figure.id, figure]));
  const lines: Headline[] = [];

  const headcount = byId.get("headcount")!;
  const headcountChange = figureChange(headcount);
  const starters = byId.get("starters")!.value ?? 0;
  const leavers = byId.get("leavers")!.value ?? 0;
  if (headcount.value != null && headcount.value > 0) {
    const flow = `${starters} ${starters === 1 ? "starter" : "starters"} and ${leavers} ${leavers === 1 ? "leaver" : "leavers"}`;
    lines.push({
      tone: "neutral",
      text:
        headcountChange && headcountChange.direction !== "same"
          ? `Headcount is ${formatFigure(headcount.value, "count")}, ${headcountChange.direction} ${Math.abs((headcount.value ?? 0) - (headcount.previous ?? 0))} on a year earlier, with ${flow}.`
          : `Headcount is ${formatFigure(headcount.value, "count")}, with ${flow}.`,
    });
  }

  const turnover = byId.get("turnover")!;
  const firstYear = byId.get("first-year")!;
  if (leavers > 0) {
    const change = figureChange(turnover);
    let text = `Turnover was ${formatFigure(turnover.value, "percent")}`;
    if (change && change.direction !== "same") text += `, ${change.direction} from ${formatFigure(turnover.previous, "percent")}`;
    text += ".";
    if (leavers >= 2 && (firstYear.value ?? 0) >= 50) {
      text += ` ${firstYear.value === 100 ? "Every leaver" : `${Math.round(firstYear.value!)}% of leavers`} left within their first year.`;
    }
    lines.push({ text, tone: change?.tone ?? ((firstYear.value ?? 0) >= 50 && leavers >= 2 ? "bad" : "neutral") });
  } else if (headcount.value) {
    lines.push({ text: "Nobody left in this period.", tone: "good" });
  }

  const gross = byId.get("gross");
  const grossChange = gross ? figureChange(gross) : null;
  if (gross?.value) {
    lines.push({
      tone: "neutral",
      text:
        gross.previous === 0
          ? `Payroll cost ${formatFigure(gross.value, "money")} in gross pay; there was no posted pay a year earlier.`
          : grossChange && grossChange.direction !== "same"
          ? `Payroll cost ${formatFigure(gross.value, "money")}, ${grossChange.text.replace(/^[+−]/, "")} ${grossChange.direction === "up" ? "more" : "less"} than a year earlier.`
          : `Payroll cost ${formatFigure(gross.value, "money")} in gross pay.`,
    });
  } else {
    const days = current.leave.daysByMonth;
    const peak = Math.max(0, ...days);
    if (peak > 0) {
      const index = days.indexOf(peak);
      lines.push({
        tone: "neutral",
        text: `Leave peaked in ${longMonth(current.months[index]!)} at ${formatFigure(peak, "days")}.`,
      });
    }
  }

  return lines.slice(0, 3);
}
