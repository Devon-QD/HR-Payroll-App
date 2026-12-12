import type { StatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";

import { TT_HEALTH_SURCHARGE_2026 } from "./health-surcharge";
import { TT_NIS_CLASS_Z_2027_RATES } from "./nis-class-z-seed-data";
import { TT_NIS_2027_CLASSES } from "./nis-seed-data";
import { TT_PAYE_2026_CONFIG } from "./statutory-test-values.fixture";

/** 2027 rates for calculator tests. */
const schedule = {
  effectiveFrom: "2027-01-04",
  effectiveTo: null,
  versionLabel: "2027",
  isActive: true,
  isCurrent: true,
  notes: null,
};

export const RATES = {
  asOf: "2027-01-31",
  taxYear: 2027,
  paye: {
    ...schedule,
    id: "paye",
    countryCode: "TT",
    taxYear: 2027,
    currencyCode: "TTD",
    personalAllowanceAnnual: String(TT_PAYE_2026_CONFIG.personalAllowanceAnnual),
    nisDeductiblePortion: String(TT_PAYE_2026_CONFIG.nisDeductiblePortion),
    approvedDeductionCapAnnual: String(TT_PAYE_2026_CONFIG.approvedDeductionCapAnnual),
    sourceReference: null,
    approvedByUserId: null,
    approvedAt: null,
    brackets: TT_PAYE_2026_CONFIG.brackets.map((bracket, index) => ({
      id: String(index),
      upToAmount: bracket.upToAmount == null ? null : String(bracket.upToAmount),
      ratePercent: String(bracket.ratePercent),
      sortOrder: index,
    })),
  },
  nisClasses: TT_NIS_2027_CLASSES.map((row) => ({
    ...schedule,
    id: row.classCode,
    classCode: row.classCode,
    monthlyMin: String(row.monthlyMin),
    monthlyMax: row.monthlyMax == null ? null : String(row.monthlyMax),
    employeeWeeklyAmount: String(row.employeeWeeklyAmount),
    employerWeeklyAmount: String(row.employerWeeklyAmount),
  })),
  classZRates: TT_NIS_CLASS_Z_2027_RATES.map((row, index) => ({
    ...schedule,
    id: String(index),
    monthlyMin: String(row.monthlyMin),
    monthlyMax: row.monthlyMax == null ? null : String(row.monthlyMax),
    employerWeeklyAmount: String(row.employerWeeklyAmount),
  })),
  nisEligibility: { fullRetirementAge: 65, earlyRetirementAge: 60 },
  health: {
    ...schedule,
    ...TT_HEALTH_SURCHARGE_2026,
    id: "health",
    higherWeeklyAmount: String(TT_HEALTH_SURCHARGE_2026.higherWeeklyAmount),
    lowerWeeklyAmount: String(TT_HEALTH_SURCHARGE_2026.lowerWeeklyAmount),
    weeklyEarningsThreshold: String(TT_HEALTH_SURCHARGE_2026.weeklyEarningsThreshold),
    monthlyEarningsThreshold: String(TT_HEALTH_SURCHARGE_2026.monthlyEarningsThreshold),
  },
} as unknown as StatutoryConfigBundle;
