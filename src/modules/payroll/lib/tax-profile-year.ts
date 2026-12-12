import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";

/**
 * Tax years the tax profile form on Payroll Setup can save to: this year, and
 * next year so TD1s can be recorded before 1 January.
 */
export function taxProfileYearChoices(
  todayKey: string = toStatutoryAsOfKey(new Date()),
): [current: number, next: number] {
  const current = taxYearFromAsOfKey(todayKey);
  return [current, current + 1];
}

/** Year from `?year=`; anything that is not a choice means this year. */
export function parseTaxProfileYear(
  value: string | string[] | undefined,
  todayKey?: string,
): number {
  const choices = taxProfileYearChoices(todayKey);
  return choices.find((year) => String(year) === value) ?? choices[0];
}

/** Payroll Setup, opened at the tax profile form for `taxYear`. */
export function taxProfileHref(employeeId: string, taxYear: number): string {
  return `/payroll/employees/${employeeId}?year=${taxYear}#tax`;
}

/**
 * Tax year a missing profile / TD1 notice is about, when the form can save to
 * that year. Null for every other notice. The wording comes from
 * `taxYearProfileWarnings`; the tests keep the two in step.
 */
export function fixableTaxProfileYear(
  notice: string,
  todayKey?: string,
): number | null {
  const match =
    /^(\d{4}) tax profile has no TD1 recorded/.exec(notice) ??
    /^No (\d{4}) tax profile \/ TD1 on file/.exec(notice);
  if (!match) return null;
  const year = Number(match[1]);
  return taxProfileYearChoices(todayKey).includes(year) ? year : null;
}
