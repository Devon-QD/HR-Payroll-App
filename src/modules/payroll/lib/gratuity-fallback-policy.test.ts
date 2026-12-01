import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { calculateContractGratuity } from "./calculate-gratuity";
import {
  gratuityConfigWarnings,
  gratuityPolicyMissingTaxBands,
  parseGratuityFallbackPolicy,
} from "./gratuity-fallback-policy";
import { TT_DEFAULT_GRATUITY_TAX_BANDS } from "./statutory-test-values.fixture";

/** The value the hard-wired `defaultTtGratuityPolicyInput()` used to return. */
const LEGACY_FALLBACK = {
  formulaKind: "PCT_OF_TERM_EARNINGS",
  defaultRatePercent: 20,
  taxMode: "TIERED",
  flatTaxRatePercent: null,
  applyPersonalAllowance: false,
  minServiceMonths: null,
  taxBands: TT_DEFAULT_GRATUITY_TAX_BANDS,
} as const;

function seededMigrationValue(): unknown {
  const sql = readFileSync(
    path.join(
      process.cwd(),
      "prisma/migrations/20261201173000_gratuity_fallback_policy_setting/migration.sql",
    ),
    "utf8",
  );
  const match = sql.match(/'(\{"formulaKind".*?\})'::jsonb/);
  expect(match).not.toBeNull();
  return JSON.parse(match![1]);
}

describe("gratuity fallback policy setting", () => {
  it("the seeded migration value parses to exactly the legacy hard-wired fallback", () => {
    const parsed = parseGratuityFallbackPolicy(seededMigrationValue());
    expect(parsed.configured).toBe(true);
    expect(parsed.input).toEqual(LEGACY_FALLBACK);
  });

  it("calculates identical gratuity to the legacy fallback", () => {
    const parsed = parseGratuityFallbackPolicy(seededMigrationValue()).input;
    for (const baseSalary of [8_000, 45_000, 160_000]) {
      const args = {
        startDate: new Date("2024-01-01T00:00:00Z"),
        endDate: new Date("2026-12-31T00:00:00Z"),
        baseSalary,
      };
      expect(calculateContractGratuity({ ...args, policy: parsed })).toEqual(
        calculateContractGratuity({
          ...args,
          policy: { ...LEGACY_FALLBACK, taxBands: [...LEGACY_FALLBACK.taxBands] },
        }),
      );
    }
  });

  it("a missing setting is unconfigured with no tax bands, never invented rates", () => {
    const parsed = parseGratuityFallbackPolicy(null);
    expect(parsed.configured).toBe(false);
    expect(parsed.input.taxBands).toEqual([]);
    expect(gratuityPolicyMissingTaxBands(parsed.input)).toBe(true);
  });

  it("drops malformed bands and keeps open-ended ones", () => {
    const parsed = parseGratuityFallbackPolicy({
      taxMode: "TIERED",
      taxBands: [
        { upToAmount: "500000", ratePercent: "10" },
        { upToAmount: null, ratePercent: "bad" },
        { upToAmount: null, ratePercent: 15 },
      ],
    });
    expect(parsed.input.taxBands).toEqual([
      { upToAmount: 500_000, ratePercent: 10 },
      { upToAmount: null, ratePercent: 15 },
    ]);
  });

  it("warns for a missing fallback and for active tiered policies without bands", () => {
    const warnings = gratuityConfigWarnings({
      fallback: parseGratuityFallbackPolicy(null),
      policies: [
        { versionLabel: "TT 2026", effectiveFrom: "2026-01-01", isActive: true, taxMode: "TIERED", taxBands: [] },
        { versionLabel: "old", effectiveFrom: "2020-01-01", isActive: false, taxMode: "TIERED", taxBands: [] },
        { versionLabel: "flat", effectiveFrom: "2027-01-01", isActive: true, taxMode: "FLAT", taxBands: [] },
      ],
    });
    expect(warnings.map((warning) => warning.code)).toEqual([
      "GRATUITY_FALLBACK_MISSING",
      "GRATUITY_POLICY_NO_BANDS",
    ]);
  });

  it("no warnings when the seeded fallback and banded policies are present", () => {
    expect(
      gratuityConfigWarnings({
        fallback: parseGratuityFallbackPolicy(seededMigrationValue()),
        policies: [
          { versionLabel: "TT 2026", effectiveFrom: "2026-01-01", isActive: true, taxMode: "TIERED", taxBands: [{}, {}] },
        ],
      }),
    ).toEqual([]);
  });
});
