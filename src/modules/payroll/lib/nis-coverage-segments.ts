/**
 * Per-contract-segment NIS: look up class from each segment’s taxable earnings
 * (prorated days worked), charge weekly × Mondays covered by that segment.
 */

import { weeksPerRange, type ContributionWeekMethod } from "@/src/modules/payroll/lib/contribution-weeks";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import {
  computeEmployeeNisStatutory,
  nisClassEarnings,
  type NisClassBasis,
  type NisContributionResult,
  type NisEarningsClassInput,
} from "@/src/modules/payroll/lib/nis-contribution";
import type { NisClassZRateInput } from "@/src/modules/payroll/lib/nis-class-z";
import type { NisContributionCategory } from "@/src/modules/payroll/lib/nis-eligibility";

export type NisCoverageSegmentInput = {
  startDate: string;
  endDate: string;
  /** Prorated taxable earnings for this segment (before extra allocation). */
  taxableEarnings: number;
};

export type NisCoverageSegmentResult = {
  startDate: string;
  endDate: string;
  taxableEarnings: number;
  lookupEarnings: number;
  weeksInPeriod: number;
  contribution: NisContributionResult;
};

export type ComputeNisByCoverageSegmentsResult = {
  aggregate: NisContributionResult;
  segments: NisCoverageSegmentResult[];
  /** True when NORMAL segments resolve to more than one class code. */
  mixedClasses: boolean;
};

function allocateExtraByWeight(
  segments: NisCoverageSegmentInput[],
  extraTaxable: number,
): number[] {
  const amount = roundToCents(Math.max(0, extraTaxable));
  if (segments.length === 0 || amount <= 0) {
    return segments.map(() => 0);
  }

  const totalTaxable = roundToCents(
    segments.reduce((sum, segment) => sum + Math.max(0, segment.taxableEarnings), 0),
  );

  if (totalTaxable <= 0) {
    const shares = segments.map(() => 0);
    shares[shares.length - 1] = amount;
    return shares;
  }

  let remaining = amount;
  return segments.map((segment, index) => {
    const isLast = index === segments.length - 1;
    if (isLast) {
      return remaining;
    }
    const share = roundToCents(
      amount * (Math.max(0, segment.taxableEarnings) / totalTaxable),
    );
    remaining = roundToCents(remaining - share);
    return share;
  });
}

function emptyAggregate(weeksInPeriod: number): NisContributionResult {
  return {
    classCode: null,
    employeeWeekly: 0,
    employerWeekly: 0,
    employeeMonthly: 0,
    employerMonthly: 0,
    totalMonthly: 0,
    weeksInPeriod,
    belowMinimum: true,
    category: "NORMAL",
    classZEmployerMonthly: 0,
    classZEmployerWeekly: 0,
    classZCalculatedEmployerMonthly: 0,
    classZOverrideApplied: false,
    eligibilityReason: "No employment coverage in period",
    transitionAlert: null,
  };
}

/**
 * Compute NIS separately for each coverage segment, then sum period amounts.
 */
export function computeNisByCoverageSegments(input: {
  periodStart: Date | string;
  periodEnd: Date | string;
  segments: NisCoverageSegmentInput[];
  extraTaxable?: number;
  classes: NisEarningsClassInput[];
  classZRates?: NisClassZRateInput[];
  dateOfBirth?: Date | string | null;
  asOf: Date;
  exemptFromNis?: boolean;
  receivingNisRetirementBenefit?: boolean;
  categoryOverride?: NisContributionCategory | null;
  overrideEffectiveFrom?: Date | string | null;
  overrideEffectiveTo?: Date | string | null;
  eligibilityConfig?: {
    fullRetirementAge: number;
    earlyRetirementAge: number;
  };
  /** Pay rules: which weeks count (Mondays, as before, or any day). */
  weekMethod?: ContributionWeekMethod;
  /** Pay rules: what pay picks the class (the period's, as before, or per week). */
  classBasis?: NisClassBasis;
}): ComputeNisByCoverageSegmentsResult {
  if (input.segments.length === 0) {
    return {
      aggregate: emptyAggregate(0),
      segments: [],
      mixedClasses: false,
    };
  }

  const extraShares = allocateExtraByWeight(
    input.segments,
    input.extraTaxable ?? 0,
  );

  const weeksBySegment = weeksPerRange(
    input.periodStart,
    input.periodEnd,
    input.segments.map((segment) => ({ startDate: segment.startDate, endDate: segment.endDate })),
    input.weekMethod ?? "MONDAYS",
  );
  const segmentResults: NisCoverageSegmentResult[] = input.segments.map(
    (segment, index) => {
      const weeksInPeriod = weeksBySegment[index] ?? 0;
      const lookupEarnings = roundToCents(
        Math.max(0, segment.taxableEarnings) + (extraShares[index] ?? 0),
      );
      const contribution = computeEmployeeNisStatutory({
        monthlySalary: nisClassEarnings(lookupEarnings, weeksInPeriod, input.classBasis),
        classes: input.classes,
        classZRates: input.classZRates ?? [],
        weeksInPeriod,
        dateOfBirth: input.dateOfBirth,
        asOf: input.asOf,
        exemptFromNis: input.exemptFromNis,
        receivingNisRetirementBenefit: input.receivingNisRetirementBenefit,
        categoryOverride: input.categoryOverride,
        overrideEffectiveFrom: input.overrideEffectiveFrom,
        overrideEffectiveTo: input.overrideEffectiveTo,
        eligibilityConfig: input.eligibilityConfig,
      });

      return {
        startDate: segment.startDate,
        endDate: segment.endDate,
        taxableEarnings: roundToCents(Math.max(0, segment.taxableEarnings)),
        lookupEarnings,
        weeksInPeriod,
        contribution,
      };
    },
  );

  const weeksInPeriod = segmentResults.reduce(
    (sum, row) => sum + row.weeksInPeriod,
    0,
  );
  const employeeMonthly = roundToCents(
    segmentResults.reduce(
      (sum, row) => sum + row.contribution.employeeMonthly,
      0,
    ),
  );
  const employerMonthly = roundToCents(
    segmentResults.reduce(
      (sum, row) => sum + row.contribution.employerMonthly,
      0,
    ),
  );
  const classZEmployerMonthly = roundToCents(
    segmentResults.reduce(
      (sum, row) => sum + row.contribution.classZEmployerMonthly,
      0,
    ),
  );
  const classZCalculatedEmployerMonthly = roundToCents(
    segmentResults.reduce(
      (sum, row) => sum + row.contribution.classZCalculatedEmployerMonthly,
      0,
    ),
  );

  const categories = new Set(
    segmentResults.map((row) => row.contribution.category),
  );
  const category =
    categories.has("EXEMPT") && categories.size === 1
      ? "EXEMPT"
      : categories.has("CLASS_Z") && !categories.has("NORMAL")
        ? "CLASS_Z"
        : categories.has("EXEMPT") && !categories.has("NORMAL")
          ? "EXEMPT"
          : "NORMAL";

  const normalClassCodes = [
    ...new Set(
      segmentResults
        .filter(
          (row) =>
            row.contribution.category === "NORMAL" &&
            !row.contribution.belowMinimum &&
            row.contribution.classCode != null,
        )
        .map((row) => row.contribution.classCode as string),
    ),
  ];
  const mixedClasses = normalClassCodes.length > 1;

  let classCode: string | null = null;
  let employeeWeekly = 0;
  let employerWeekly = 0;
  let classZEmployerWeekly = 0;

  if (category === "CLASS_Z") {
    classCode = "Z";
    classZEmployerWeekly =
      weeksInPeriod > 0
        ? roundToCents(classZEmployerMonthly / weeksInPeriod)
        : 0;
  } else if (normalClassCodes.length === 1) {
    classCode = normalClassCodes[0]!;
    const sample = segmentResults.find(
      (row) => row.contribution.classCode === classCode,
    )!.contribution;
    employeeWeekly = sample.employeeWeekly;
    employerWeekly = sample.employerWeekly;
  } else if (weeksInPeriod > 0 && employeeMonthly > 0) {
    employeeWeekly = roundToCents(employeeMonthly / weeksInPeriod);
    employerWeekly = roundToCents(employerMonthly / weeksInPeriod);
  }

  const belowMinimum =
    segmentResults.every((row) => row.contribution.belowMinimum) &&
    employeeMonthly === 0 &&
    classZEmployerMonthly === 0;

  const first = segmentResults[0]!.contribution;

  return {
    aggregate: {
      classCode,
      employeeWeekly,
      employerWeekly,
      employeeMonthly,
      employerMonthly,
      totalMonthly: roundToCents(
        employeeMonthly + employerMonthly + classZEmployerMonthly,
      ),
      weeksInPeriod,
      belowMinimum,
      category,
      classZEmployerMonthly,
      classZEmployerWeekly,
      classZCalculatedEmployerMonthly,
      classZOverrideApplied: segmentResults.some(
        (row) => row.contribution.classZOverrideApplied,
      ),
      eligibilityReason: first.eligibilityReason,
      transitionAlert: first.transitionAlert,
    },
    segments: segmentResults,
    mixedClasses,
  };
}
