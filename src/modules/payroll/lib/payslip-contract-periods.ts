import { taxableSplitAmount } from "@/src/modules/payroll/lib/allowance-classification";
import { roundToCents, sumMoney } from "@/src/modules/payroll/lib/money";
import { prorateSegmentPay } from "@/src/modules/payroll/lib/payroll-period-adjustments";
import type { ContractPaySegment } from "@/src/modules/payroll/lib/payroll-period-adjustments";

function toMonthlyPeriodAmount(amount: number, frequency: string): number {
  if (!Number.isFinite(amount)) {
    return 0;
  }

  switch (frequency.toUpperCase().replaceAll(" ", "_")) {
    case "WEEKLY":
      return roundToCents((amount * 52) / 12);
    case "BIWEEKLY":
    case "FORTNIGHTLY":
      return roundToCents((amount * 26) / 12);
    case "SEMI_MONTHLY":
      return roundToCents(amount * 2);
    case "ANNUAL":
      return roundToCents(amount / 12);
    case "ONE_TIME":
      return 0;
    case "MONTHLY":
    case "PER_PAY_PERIOD":
    default:
      return roundToCents(amount);
  }
}

export type PayslipContractPeriodBreakdown = {
  contractId: string;
  contractNumber: string | null;
  jobTitle: string;
  startDate: string;
  endDate: string;
  /** Inclusive calendar days paid in this segment. */
  days: number;
  periodDays: number;
  /** Full monthly rate on the contract (before proration). */
  monthlyRate: number;
  /** Prorated base salary for the segment. */
  baseSalary: number;
  /** Prorated allowances total for the segment. */
  allowancesTotal: number;
  /** Prorated gross (base + allowances) for the segment. */
  grossPay: number;
  /** Taxable earnings attributed to this segment. */
  taxableEarnings: number;
  /**
   * PAYE/Health: display share of the month total by taxable weight.
   * NIS: actual per-segment contribution when computed by period earnings.
   */
  allocatedPaye: number;
  allocatedNisEmployee: number;
  allocatedNisEmployer: number;
  allocatedHealth: number;
  /** NIS class / weekly for this segment (when per-segment NIS was used). */
  nisClassCode: string | null;
  nisEmployeeWeekly: number;
  nisEmployerWeekly: number;
  nisWeeksInPeriod: number;
};

function formatDisplayRange(startDate: string, endDate: string): string {
  const start = new Date(`${startDate}T12:00:00.000Z`);
  const end = new Date(`${endDate}T12:00:00.000Z`);
  const sameMonth =
    start.getUTCFullYear() === end.getUTCFullYear() &&
    start.getUTCMonth() === end.getUTCMonth();

  const startDay = start.getUTCDate();
  const endDay = end.getUTCDate();
  const monthYear = end.toLocaleString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

  if (sameMonth && startDay === endDay) {
    return `${startDay} ${monthYear}`;
  }
  if (sameMonth) {
    return `${startDay}–${endDay} ${monthYear}`;
  }

  const startLabel = start.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const endLabel = end.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return `${startLabel} – ${endLabel}`;
}

export function formatContractPeriodSalaryLabel(input: {
  jobTitle: string;
  contractNumber?: string | null;
}): string {
  return `Base salary — ${input.jobTitle}`;
}

export function formatContractPeriodSalaryDetail(input: {
  startDate: string;
  endDate: string;
  days: number;
  periodDays: number;
  monthlyRate: number;
  /** When a part month is counted another way (Settings → Pay rules). */
  counted?: number;
  countedOf?: number;
  countUnit?: string;
}): string {
  const range = formatDisplayRange(input.startDate, input.endDate);
  const count =
    input.countUnit && input.countUnit !== "calendar days"
      ? `${input.counted} of ${input.countedOf} ${input.countUnit}`
      : `${input.days} of ${input.periodDays} days`;
  return `${range} · ${count} · monthly rate ${input.monthlyRate.toFixed(2)}`;
}

export type SegmentNisStamp = {
  startDate: string;
  endDate: string;
  employeeMonthly: number;
  employerMonthly: number;
  classCode: string | null;
  employeeWeekly: number;
  employerWeekly: number;
  weeksInPeriod: number;
};

export type ProratedContractSegment = {
  baseSalary: number;
  allowances: Array<
    ContractPaySegment["allowances"][number] & {
      /** Monthly equivalent before pro-rating. */
      monthlyAmount: number;
      /** Pro-rated amount for this period. */
      proratedAmount: number;
    }
  >;
  allowancesTotal: number;
  grossPay: number;
  taxableEarnings: number;
  /** NIS base for the segment. Matches taxableEarnings when allowances have no treatment. */
  nisAssessableEarnings: number;
};

/**
 * Pro-rate a contract segment's pay. Gross is the monthly total pro-rated and
 * rounded once; any rounding cent goes on base salary so the lines add up.
 */
export function prorateContractSegment(
  segment: ContractPaySegment,
): ProratedContractSegment {
  const monthly = segment.allowances.map((allowance) =>
    toMonthlyPeriodAmount(allowance.amount, allowance.frequency),
  );
  const pay = prorateSegmentPay({
    baseSalary: segment.baseSalary,
    allowances: monthly,
    factor: segment.factor,
  });
  const allowances = segment.allowances.map((allowance, index) => ({
    ...allowance,
    monthlyAmount: monthly[index]!,
    proratedAmount: pay.allowances[index]!,
  }));
  const allowancesTotal = sumMoney(
    ...allowances.map((allowance) => allowance.proratedAmount),
  );
  const taxableAllowances = sumMoney(
    ...allowances.map((allowance) => taxableSplitAmount(allowance, "paye")),
  );
  const nisAllowances = sumMoney(
    ...allowances.map((allowance) => taxableSplitAmount(allowance, "nis")),
  );
  return {
    baseSalary: pay.baseSalary,
    allowances,
    allowancesTotal,
    grossPay: pay.total,
    taxableEarnings: sumMoney(pay.baseSalary, taxableAllowances),
    nisAssessableEarnings: sumMoney(pay.baseSalary, nisAllowances),
  };
}

/** Prorated taxable earnings for a contract pay segment (salary + taxable allowances). */
export function taxableEarningsForContractSegment(
  segment: ContractPaySegment,
): number {
  return prorateContractSegment(segment).taxableEarnings;
}

export function nisAssessableEarningsForContractSegment(
  segment: ContractPaySegment,
): number {
  return prorateContractSegment(segment).nisAssessableEarnings;
}

/**
 * Build period cards: PAYE by taxable weight; NIS from per-segment stamps when
 * provided; Health is the standard weekly rate times weeks worked in the
 * period when that matches the month total, otherwise taxable weight.
 */
export function buildPayslipContractPeriodBreakdowns(input: {
  segments: ContractPaySegment[];
  periodDays: number;
  payeAmount: number;
  nisEmployeeAmount: number;
  nisEmployerAmount?: number;
  healthAmount: number;
  /** Standard Health weekly rate. Used with each segment's contribution weeks. */
  healthWeeklyAmount?: number;
  /** When set (same order/dates as segments), NIS amounts are not weight-split. */
  nisBySegment?: SegmentNisStamp[];
}): PayslipContractPeriodBreakdown[] {
  if (input.segments.length === 0) {
    return [];
  }

  const drafts = input.segments.map((segment) => {
    const { baseSalary, allowancesTotal, grossPay, taxableEarnings } =
      prorateContractSegment(segment);

    const draft: PayslipContractPeriodBreakdown = {
      contractId: segment.contractId,
      contractNumber: segment.contractNumber,
      jobTitle: segment.jobTitle,
      startDate: segment.startDate,
      endDate: segment.endDate,
      days: segment.days,
      periodDays: input.periodDays,
      monthlyRate: segment.baseSalary,
      baseSalary,
      allowancesTotal,
      grossPay,
      taxableEarnings,
      allocatedPaye: 0,
      allocatedNisEmployee: 0,
      allocatedNisEmployer: 0,
      allocatedHealth: 0,
      nisClassCode: null,
      nisEmployeeWeekly: 0,
      nisEmployerWeekly: 0,
      nisWeeksInPeriod: 0,
    };
    return draft;
  });

  const totalTaxable = roundToCents(
    drafts.reduce((sum, row) => sum + row.taxableEarnings, 0),
  );

  if (totalTaxable <= 0 || drafts.length === 0) {
    return drafts;
  }

  const nisStamps = input.nisBySegment ?? [];
  const useSegmentNis = nisStamps.length === drafts.length;

  let payeLeft = roundToCents(input.payeAmount);
  let nisLeft = roundToCents(input.nisEmployeeAmount);
  let nisEmployerLeft = roundToCents(input.nisEmployerAmount ?? 0);
  let healthLeft = roundToCents(input.healthAmount);

  for (let index = 0; index < drafts.length; index += 1) {
    const row = drafts[index]!;
    const isLast = index === drafts.length - 1;
    const weight = row.taxableEarnings / totalTaxable;

    if (useSegmentNis) {
      const stamp = nisStamps[index]!;
      row.allocatedNisEmployee = stamp.employeeMonthly;
      row.allocatedNisEmployer = stamp.employerMonthly;
      row.nisClassCode = stamp.classCode;
      row.nisEmployeeWeekly = stamp.employeeWeekly;
      row.nisEmployerWeekly = stamp.employerWeekly;
      row.nisWeeksInPeriod = stamp.weeksInPeriod;
    }

    if (isLast) {
      row.allocatedPaye = payeLeft;
      row.allocatedHealth = healthLeft;
      if (!useSegmentNis) {
        row.allocatedNisEmployee = nisLeft;
        row.allocatedNisEmployer = nisEmployerLeft;
      }
    } else {
      row.allocatedPaye = roundToCents(input.payeAmount * weight);
      row.allocatedHealth = roundToCents(input.healthAmount * weight);
      payeLeft = roundToCents(payeLeft - row.allocatedPaye);
      healthLeft = roundToCents(healthLeft - row.allocatedHealth);
      if (!useSegmentNis) {
        row.allocatedNisEmployee = roundToCents(
          input.nisEmployeeAmount * weight,
        );
        row.allocatedNisEmployer = roundToCents(
          (input.nisEmployerAmount ?? 0) * weight,
        );
        nisLeft = roundToCents(nisLeft - row.allocatedNisEmployee);
        nisEmployerLeft = roundToCents(
          nisEmployerLeft - row.allocatedNisEmployer,
        );
      }
    }
  }

  if (
    input.healthWeeklyAmount != null &&
    input.healthWeeklyAmount > 0 &&
    useSegmentNis
  ) {
    const byWeeks = drafts.map((row) =>
      roundToCents(input.healthWeeklyAmount! * row.nisWeeksInPeriod),
    );
    const weekSum = roundToCents(
      byWeeks.reduce((sum, amount) => sum + amount, 0),
    );
    if (weekSum === roundToCents(input.healthAmount)) {
      drafts.forEach((row, index) => {
        row.allocatedHealth = byWeeks[index]!;
      });
    }
  }

  return drafts;
}
