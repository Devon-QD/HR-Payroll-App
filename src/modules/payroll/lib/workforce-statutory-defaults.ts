/**
 * Statutory treatment defaults per workforce category.
 *
 * Stored as DomainSetting `payroll.workforce_statutory_defaults` (JSON,
 * editable under Administration → Settings). Used only to PRE-FILL new
 * payroll profiles and to raise readiness warnings — existing profiles are
 * never changed automatically.
 *
 * Default: BOARD → PAYE only (exempt from NIS and Health Surcharge).
 */

export const WORKFORCE_STATUTORY_DEFAULTS_SETTING_CODE =
  "payroll.workforce_statutory_defaults";

export type StatutoryDefaults = {
  exemptFromNis: boolean;
  exemptFromHealthSurcharge: boolean;
  exemptFromPaye: boolean;
};

export type WorkforceStatutoryDefaults = Record<string, StatutoryDefaults>;

export const KNOWN_CATEGORIES = ["EMPLOYEE", "AGENT", "BOARD", "CONTRACTOR"] as const;

export const DEFAULT_WORKFORCE_STATUTORY_DEFAULTS: WorkforceStatutoryDefaults = {
  BOARD: {
    exemptFromNis: true,
    exemptFromHealthSurcharge: true,
    exemptFromPaye: false,
  },
};

/** Tolerant parser; unknown categories and non-boolean flags are dropped. */
export function parseWorkforceStatutoryDefaults(
  value: unknown,
): WorkforceStatutoryDefaults {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_WORKFORCE_STATUTORY_DEFAULTS };
  }

  const result: WorkforceStatutoryDefaults = {};

  for (const category of KNOWN_CATEGORIES) {
    const entry = (value as Record<string, unknown>)[category];

    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      continue;
    }

    const record = entry as Record<string, unknown>;
    result[category] = {
      exemptFromNis: record.exemptFromNis === true,
      exemptFromHealthSurcharge: record.exemptFromHealthSurcharge === true,
      exemptFromPaye: record.exemptFromPaye === true,
    };
  }

  return result;
}

export function statutoryDefaultsForCategory(
  defaults: WorkforceStatutoryDefaults,
  category: string | null | undefined,
): StatutoryDefaults | null {
  return category ? (defaults[category] ?? null) : null;
}

function categoryLabel(category: string): string {
  return category === "BOARD"
    ? "Board member"
    : category.charAt(0) + category.slice(1).toLowerCase();
}

/**
 * Readiness warnings when a profile is liable for a deduction its workforce
 * category's default exempts (e.g. a board member charged NIS). Warnings
 * only — the profile is not changed.
 */
export function statutoryDefaultMismatchWarnings(input: {
  workforceCategory: string | null | undefined;
  defaults: StatutoryDefaults | null;
  profile: {
    exemptFromNis: boolean;
    exemptFromHealthSurcharge: boolean;
    exemptFromPaye: boolean;
  } | null;
}): string[] {
  if (!input.defaults || !input.profile || !input.workforceCategory) {
    return [];
  }

  const charged: string[] = [];

  if (input.defaults.exemptFromNis && !input.profile.exemptFromNis) {
    charged.push("NIS");
  }
  if (
    input.defaults.exemptFromHealthSurcharge &&
    !input.profile.exemptFromHealthSurcharge
  ) {
    charged.push("Health Surcharge");
  }
  if (input.defaults.exemptFromPaye && !input.profile.exemptFromPaye) {
    charged.push("PAYE");
  }

  if (charged.length === 0) {
    return [];
  }

  return [
    `${categoryLabel(input.workforceCategory)}: the ${input.workforceCategory} default is exempt from ${charged.join(" and ")}, but this profile is not. Review the statutory exemptions before the next pay run.`,
  ];
}
