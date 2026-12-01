/**
 * TEST-ONLY statutory values. Production code must read effective-dated
 * configuration (PayeTaxConfig, GratuityPolicy, payroll.gratuity_fallback_policy)
 * — never these constants. Kept here so existing calculation tests retain a
 * stable, known schedule.
 */
import type { GratuityTaxBandInput } from "./calculate-gratuity";
import type { PayeTaxConfigInput } from "./paye-contribution";

/** T&T individual PAYE rates (2026) as seeded. */
export const TT_PAYE_2026_CONFIG: PayeTaxConfigInput = {
  personalAllowanceAnnual: 90_000,
  nisDeductiblePortion: 0.7,
  approvedDeductionCapAnnual: 60_000,
  brackets: [
    { upToAmount: 1_000_000, ratePercent: 25, sortOrder: 0 },
    { upToAmount: null, ratePercent: 30, sortOrder: 1 },
  ],
};

/** TT IRD contract gratuity bands: 25% to 1,000,000; 30% above. */
export const TT_DEFAULT_GRATUITY_TAX_BANDS: GratuityTaxBandInput[] = [
  { upToAmount: 1_000_000, ratePercent: 25 },
  { upToAmount: null, ratePercent: 30 },
];
