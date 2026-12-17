/**
 * Gratuity policy used when NO effective-dated GratuityPolicy covers the
 * contract end date (e.g. a contract that ended before the first policy).
 *
 * Stored as DomainSetting `payroll.gratuity_fallback_policy` (JSON, editable
 * under Administration → Settings) instead of being hard-wired. The migration
 * that introduced it seeded today's IRD values only where the setting did not
 * already exist. When the setting is missing the fallback has NO tax bands and
 * settings/readiness screens raise a warning rather than inventing rates.
 */
import type {
  GratuityFormulaKind,
  GratuityPolicyInput,
  GratuityTaxBandInput,
  GratuityTaxMode,
} from "@/src/modules/payroll/lib/calculate-gratuity";

export const GRATUITY_FALLBACK_POLICY_SETTING_CODE =
  "payroll.gratuity_fallback_policy";

export type GratuityFallbackPolicy = {
  /** False when the setting row is missing or inactive. */
  configured: boolean;
  input: GratuityPolicyInput;
};

const FORMULA_KINDS: GratuityFormulaKind[] = [
  "PCT_OF_TERM_EARNINGS",
  "PCT_OF_FINAL_MONTHLY_YEARS",
  "DAYS_PER_YEAR",
  "FLAT_AMOUNT",
];
const TAX_MODES: GratuityTaxMode[] = ["NONE", "FLAT", "TIERED"];

/** Non-band defaults used only when the setting row itself is missing. */
const UNCONFIGURED_BASE: GratuityPolicyInput = {
  formulaKind: "PCT_OF_TERM_EARNINGS",
  defaultRatePercent: 20,
  taxMode: "TIERED",
  flatTaxRatePercent: null,
  applyPersonalAllowance: false,
  minServiceMonths: null,
  taxBands: [],
};

function finiteNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const numeric = typeof value === "number" ? value : Number(String(value));
  return Number.isFinite(numeric) ? numeric : null;
}

function parseBands(value: unknown): GratuityTaxBandInput[] {
  if (!Array.isArray(value)) return [];
  const bands: GratuityTaxBandInput[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const rate = finiteNumber(record.ratePercent);
    if (rate == null || rate < 0) continue;
    const upTo = finiteNumber(record.upToAmount);
    bands.push({ upToAmount: upTo, ratePercent: rate });
  }
  return bands;
}

/** Tolerant parser for the stored JSON; null/invalid → unconfigured. */
export function parseGratuityFallbackPolicy(
  value: unknown,
): GratuityFallbackPolicy {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { configured: false, input: { ...UNCONFIGURED_BASE, taxBands: [] } };
  }
  const record = value as Record<string, unknown>;
  const formulaKind = FORMULA_KINDS.includes(
    record.formulaKind as GratuityFormulaKind,
  )
    ? (record.formulaKind as GratuityFormulaKind)
    : UNCONFIGURED_BASE.formulaKind;
  const taxMode = TAX_MODES.includes(record.taxMode as GratuityTaxMode)
    ? (record.taxMode as GratuityTaxMode)
    : UNCONFIGURED_BASE.taxMode;

  return {
    configured: true,
    input: {
      formulaKind,
      defaultRatePercent:
        finiteNumber(record.defaultRatePercent) ??
        UNCONFIGURED_BASE.defaultRatePercent,
      taxMode,
      flatTaxRatePercent: finiteNumber(record.flatTaxRatePercent),
      applyPersonalAllowance: record.applyPersonalAllowance === true,
      minServiceMonths: finiteNumber(record.minServiceMonths),
      daysPerYearOfService: finiteNumber(record.daysPerYearOfService) ?? undefined,
      daysInYearBasis: finiteNumber(record.daysInYearBasis) ?? undefined,
      taxBands: parseBands(record.taxBands),
    },
  };
}

/** True when a TIERED policy has no usable bands (tax would compute as 0). */
export function gratuityPolicyMissingTaxBands(policy: {
  taxMode: GratuityTaxMode;
  taxBands?: ReadonlyArray<unknown> | null;
}): boolean {
  return policy.taxMode === "TIERED" && (policy.taxBands?.length ?? 0) === 0;
}

export type GratuityConfigWarning = { code: string; message: string };

/** Settings/readiness warnings for gratuity tax configuration. */
export function gratuityConfigWarnings(input: {
  fallback: GratuityFallbackPolicy;
  policies: ReadonlyArray<{
    versionLabel: string | null;
    effectiveFrom: string;
    isActive: boolean;
    taxMode: GratuityTaxMode;
    taxBands: ReadonlyArray<unknown>;
  }>;
}): GratuityConfigWarning[] {
  const warnings: GratuityConfigWarning[] = [];
  if (!input.fallback.configured) {
    warnings.push({
      code: "GRATUITY_FALLBACK_MISSING",
      message:
        "Some contracts may end before your earliest gratuity policy starts, and there is no backup policy for them, so their gratuity would show no tax. To fix it, add a gratuity policy dated from before those contracts end.",
    });
  } else if (gratuityPolicyMissingTaxBands(input.fallback.input)) {
    warnings.push({
      code: "GRATUITY_FALLBACK_NO_BANDS",
      message:
        "The backup gratuity policy (for contracts before your earliest dated policy) is taxed in bands but has none, so its gratuity tax would be zero. To fix it, add a gratuity policy dated from before those contracts end.",
    });
  }
  for (const policy of input.policies) {
    if (!policy.isActive) continue;
    if (gratuityPolicyMissingTaxBands(policy)) {
      warnings.push({
        code: "GRATUITY_POLICY_NO_BANDS",
        message: `Gratuity policy ${policy.versionLabel ?? policy.effectiveFrom} is tiered but has no tax bands — gratuity tax will calculate as zero.`,
      });
    }
  }
  return warnings;
}
