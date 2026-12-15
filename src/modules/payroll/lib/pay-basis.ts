/**
 * Pay engine step 5: how a contract is paid. The contract's base salary and
 * its dated salary steps hold the rate in the contract's unit: a month, a
 * day or an hour. Nothing else stores a rate. Client-safe: pure.
 */
import { DEFAULT_HOURS_PER_WEEK } from "@/src/modules/payroll/lib/minimum-wage";

export const PAY_BASES = ["SALARIED", "DAILY", "HOURLY"] as const;
export type PayBasis = (typeof PAY_BASES)[number];

/** The usual working day when a contract doesn't say. */
export const DEFAULT_HOURS_PER_DAY = 8;

export const PAY_BASIS_LABEL: Record<PayBasis, string> = {
  SALARIED: "Monthly salary",
  DAILY: "Daily rate",
  HOURLY: "Hourly rate",
};

/** "a month", "a day", "an hour": after an amount. */
export const PAY_BASIS_PER: Record<PayBasis, string> = {
  SALARIED: "a month",
  DAILY: "a day",
  HOURLY: "an hour",
};

export function parsePayBasis(value: unknown): PayBasis | null {
  return typeof value === "string" && (PAY_BASES as readonly string[]).includes(value) ? (value as PayBasis) : null;
}

export function isSalaried(basis: string | null | undefined): boolean {
  return basis == null || basis === "SALARIED";
}

/**
 * Readiness reason for a contract paid by the day or the hour: pay runs
 * work from a monthly salary until hours entry is in place.
 */
export function payBasisNotPaidYet(basis: PayBasis): string | null {
  if (basis === "DAILY") return "Paid by the day: daily pay needs days worked, and entering them isn't available yet.";
  if (basis === "HOURLY") return "Paid by the hour: hourly pay needs hours worked, and entering them isn't available yet.";
  return null;
}

/**
 * The contract rate as an amount per hour, for the minimum wage check.
 * Salaried: monthly × 12 ÷ 52 ÷ hours a week. Daily: rate ÷ hours a day.
 * Hourly: the rate.
 */
export function hourlyRateOf(input: {
  basis: PayBasis;
  rate: number;
  hoursPerWeek?: number | null;
  hoursPerDay?: number | null;
}): number {
  if (input.basis === "HOURLY") return input.rate;
  if (input.basis === "DAILY") {
    const hours = input.hoursPerDay && input.hoursPerDay > 0 ? input.hoursPerDay : DEFAULT_HOURS_PER_DAY;
    return input.rate / hours;
  }
  const week = input.hoursPerWeek && input.hoursPerWeek > 0 ? input.hoursPerWeek : DEFAULT_HOURS_PER_WEEK;
  return (input.rate * 12) / 52 / week;
}

/** "TT$ 20.50 an hour"-style text is built by callers with their money format; this gives the words. */
export function rateWords(basis: PayBasis, formatted: string): string {
  return `${formatted} ${PAY_BASIS_PER[basis]}`;
}
