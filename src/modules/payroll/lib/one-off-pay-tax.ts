/**
 * PAYE on a one-off bonus, counted once (Pay rules → "Tax on a one-off
 * bonus"). The usual pay is taxed as it always is; the bonus adds the year's
 * tax with it, less the year's tax without it, in the month it is paid.
 * Client-safe: pure.
 */
import { fromCents, roundToCents, toCents } from "@/src/modules/payroll/lib/money";
import {
  computeTaxOnChargeableIncome,
  type PayeContributionResult,
  type PayeTaxConfigInput,
} from "@/src/modules/payroll/lib/paye-contribution";

/**
 * A year's pay without this bonus: what was paid before, this month, and the
 * usual pay for every month still to come. Earlier months with nothing on
 * record count at the usual pay, so the year is never made to look too small.
 */
export function yearPayWithoutBonus(input: {
  taxableBefore: number;
  taxableThisMonth: number;
  /** Salary, allowances and recurring earnings for a full month. */
  usualMonth: number;
  /** 1 for January. */
  month: number;
  /** Earlier months paid here; null when other records already cover them. */
  monthsPaidBefore: number | null;
}): number {
  const elapsed = Math.max(0, input.month - 1);
  const missing = input.monthsPaidBefore == null ? 0 : Math.max(0, elapsed - input.monthsPaidBefore);
  const toCome = Math.max(0, 12 - input.month);
  return roundToCents(
    Math.max(0, input.taxableBefore) +
      Math.max(0, input.taxableThisMonth) +
      Math.max(0, input.usualMonth) * (missing + toCome),
  );
}

/** Annual tax on `annual` pay with the allowances and credits already worked out in `paye`. */
function annualTaxOn(annual: number, paye: PayeContributionResult, config: PayeTaxConfigInput) {
  const deductions = paye.td1
    ? paye.td1.annualDeductionsApplied
    : paye.personalAllowance + paye.approvedDeductionsApplied;
  const chargeableIncome = roundToCents(Math.max(0, annual - deductions));
  const tax = computeTaxOnChargeableIncome(chargeableIncome, config.brackets);
  return { chargeableIncome, annualTax: roundToCents(Math.max(0, tax - (paye.td1?.taxCreditsApplied ?? 0))) };
}

/** Standard PAYE for the usual pay, plus the bonus counted once. */
export function addBonusTax(input: {
  /** PAYE on the month without the bonus. */
  usual: PayeContributionResult;
  config: PayeTaxConfigInput;
  yearWithout: number;
  bonus: number;
}): PayeContributionResult {
  const { usual, config } = input;
  const annual = roundToCents(input.yearWithout + input.bonus);
  const without = annualTaxOn(input.yearWithout, usual, config);
  const withBonus = annualTaxOn(annual, usual, config);
  const bonusPaye = roundToCents(withBonus.annualTax - without.annualTax);
  return {
    ...usual,
    annualTaxableIncome: annual,
    ...withBonus,
    monthlyPaye: fromCents(toCents(usual.monthlyPaye) + toCents(bonusPaye)),
    usualPaye: usual.monthlyPaye,
    bonusPaye,
  };
}
