/**
 * Pay engine step 5: how a contract is paid. The contract's base salary and
 * its dated salary steps hold the rate in the contract's unit: a month, a
 * day or an hour. Nothing else stores a rate. Client-safe: pure.
 */
import { DEFAULT_HOURS_PER_WEEK } from "@/src/modules/payroll/lib/minimum-wage";
import { PAY_RULES_DEFAULT, salariedHourlyRate, type PayRulesVersion } from "@/src/modules/payroll/lib/pay-rules";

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
 * The contract rate as an amount per hour, for the minimum wage check.
 * Salaried: by the pay rules' choice (Settings → Pay rules; by default
 * monthly × 12 ÷ 52 ÷ hours a week). Daily: rate ÷ hours a day. Hourly: the rate.
 */
export function hourlyRateOf(input: {
  basis: PayBasis;
  rate: number;
  hoursPerWeek?: number | null;
  hoursPerDay?: number | null;
  /** The pay rules in force, and a day in the month paid. */
  rules?: Pick<PayRulesVersion, "salariedHourly" | "monthlyHours">;
  month?: string;
}): number {
  if (input.basis === "HOURLY") return input.rate;
  if (input.basis === "DAILY") {
    const hours = input.hoursPerDay && input.hoursPerDay > 0 ? input.hoursPerDay : DEFAULT_HOURS_PER_DAY;
    return input.rate / hours;
  }
  const week = input.hoursPerWeek && input.hoursPerWeek > 0 ? input.hoursPerWeek : DEFAULT_HOURS_PER_WEEK;
  return salariedHourlyRate({ monthly: input.rate, hoursPerWeek: week, rules: input.rules ?? PAY_RULES_DEFAULT[0]!, month: input.month ?? "2026-01-01" });
}

/** "TT$ 20.50 an hour"-style text is built by callers with their money format; this gives the words. */
export function rateWords(basis: PayBasis, formatted: string): string {
  return `${formatted} ${PAY_BASIS_PER[basis]}`;
}
