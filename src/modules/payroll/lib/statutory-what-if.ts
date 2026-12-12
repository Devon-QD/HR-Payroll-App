/**
 * Statutory "what-if" preview (client-safe, pure).
 *
 * A payroll officer enters a DRAFT PAYE configuration and/or picks an NIS or
 * Health Surcharge schedule; each employee's payslip for a chosen pay period
 * is calculated twice with the existing payslip code — once with the
 * statutory bundle in effect for the period, once with the draft swapped in —
 * and the differences are reported. Nothing is saved.
 */
import type { StatutoryConfigBundle } from "@/src/modules/payroll/data/get-statutory-bundle";
import type { HealthSurchargeConfigRecord } from "@/src/modules/payroll/lib/health-surcharge";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import type { NisClassZRateRecord } from "@/src/modules/payroll/lib/nis-class-z";
import type { NisEarningsClassRecord } from "@/src/modules/payroll/lib/nis-contribution";
import type { PayeTaxConfigRecord } from "@/src/modules/payroll/lib/paye-contribution";
import type { ReportExportTable } from "@/src/modules/reports/lib/report-export-table";

export type WhatIfPayeBracket = { upToAmount: number | null; ratePercent: number };

export type WhatIfPayeDraft = {
  personalAllowanceAnnual: number;
  nisDeductiblePortion: number;
  approvedDeductionCapAnnual: number;
  brackets: WhatIfPayeBracket[];
};

export const WHAT_IF_DRAFT_PAYE_ID = "what-if-draft";

export function payeDraftFromRecord(record: PayeTaxConfigRecord): WhatIfPayeDraft {
  return {
    personalAllowanceAnnual: Number(record.personalAllowanceAnnual),
    nisDeductiblePortion: Number(record.nisDeductiblePortion),
    approvedDeductionCapAnnual: Number(record.approvedDeductionCapAnnual),
    brackets: [...record.brackets]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((bracket) => ({
        upToAmount: bracket.upToAmount != null ? Number(bracket.upToAmount) : null,
        ratePercent: Number(bracket.ratePercent),
      })),
  };
}

export function validateWhatIfPayeDraft(draft: WhatIfPayeDraft): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(draft.personalAllowanceAnnual) || draft.personalAllowanceAnnual < 0) {
    errors.push("Personal allowance must be zero or more.");
  }
  if (
    !Number.isFinite(draft.nisDeductiblePortion) ||
    draft.nisDeductiblePortion < 0 ||
    draft.nisDeductiblePortion > 1
  ) {
    errors.push("NIS deductible portion must be between 0 and 1 (e.g. 0.7).");
  }
  if (
    !Number.isFinite(draft.approvedDeductionCapAnnual) ||
    draft.approvedDeductionCapAnnual < 0
  ) {
    errors.push("Approved deduction cap must be zero or more.");
  }
  if (draft.brackets.length === 0) {
    errors.push("Add at least one tax band.");
    return errors;
  }
  let previousCap = 0;
  draft.brackets.forEach((bracket, index) => {
    const label = `Band ${index + 1}`;
    if (!Number.isFinite(bracket.ratePercent) || bracket.ratePercent < 0 || bracket.ratePercent > 100) {
      errors.push(`${label}: rate must be between 0 and 100%.`);
    }
    const isLast = index === draft.brackets.length - 1;
    if (bracket.upToAmount == null) {
      if (!isLast) errors.push(`${label}: only the last band can be open-ended.`);
      return;
    }
    if (!Number.isFinite(bracket.upToAmount) || bracket.upToAmount <= previousCap) {
      errors.push(`${label}: upper limit must be above the previous band.`);
    }
    previousCap = bracket.upToAmount;
  });
  if (draft.brackets.at(-1)?.upToAmount != null) {
    errors.push("The last band must be open-ended (no upper limit).");
  }
  return errors;
}

/** Draft PAYE as an in-memory config record (never persisted). */
export function payeDraftToRecord(
  draft: WhatIfPayeDraft,
  base: { asOf: string; taxYear: number; current: PayeTaxConfigRecord | null },
): PayeTaxConfigRecord {
  return {
    id: WHAT_IF_DRAFT_PAYE_ID,
    countryCode: base.current?.countryCode ?? "TT",
    taxYear: base.taxYear,
    currencyCode: base.current?.currencyCode ?? "TTD",
    personalAllowanceAnnual: String(draft.personalAllowanceAnnual),
    nisDeductiblePortion: String(draft.nisDeductiblePortion),
    approvedDeductionCapAnnual: String(draft.approvedDeductionCapAnnual),
    effectiveFrom: base.asOf,
    effectiveTo: null,
    versionLabel: "Draft (what-if)",
    sourceReference: null,
    approvedByUserId: null,
    approvedAt: null,
    isActive: true,
    isCurrent: false,
    brackets: draft.brackets.map((bracket, index) => ({
      id: `${WHAT_IF_DRAFT_PAYE_ID}-${index}`,
      upToAmount: bracket.upToAmount != null ? String(bracket.upToAmount) : null,
      ratePercent: String(bracket.ratePercent),
      sortOrder: index,
    })),
  };
}

export type WhatIfScheduleOverrides = {
  paye?: WhatIfPayeDraft | null;
  nis?: { classes: NisEarningsClassRecord[]; classZRates: NisClassZRateRecord[] } | null;
  health?: HealthSurchargeConfigRecord | null;
};

/**
 * Current period bundle with the draft pieces swapped in. Anything not
 * overridden is the exact object the live calculation would use.
 */
export function buildWhatIfStatutoryBundle(
  current: StatutoryConfigBundle,
  overrides: WhatIfScheduleOverrides,
): StatutoryConfigBundle {
  return {
    ...current,
    paye: overrides.paye
      ? payeDraftToRecord(overrides.paye, {
          asOf: current.asOf,
          taxYear: current.taxYear,
          current: current.paye,
        })
      : current.paye,
    nisClasses: overrides.nis ? overrides.nis.classes : current.nisClasses,
    classZRates: overrides.nis ? overrides.nis.classZRates : current.classZRates,
    health: overrides.health ?? current.health,
  };
}

export type WhatIfFigures = {
  grossPay: number;
  paye: number;
  nisEmployee: number;
  nisEmployer: number;
  healthSurcharge: number;
  netPay: number;
};

export const WHAT_IF_FIGURE_KEYS = [
  "grossPay",
  "paye",
  "nisEmployee",
  "nisEmployer",
  "healthSurcharge",
  "netPay",
] as const satisfies ReadonlyArray<keyof WhatIfFigures>;

export type WhatIfEmployeeInput = {
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  workforceCategory: string;
  current: WhatIfFigures;
  draft: WhatIfFigures;
  /** e.g. an approved statutory override that pins PAYE regardless of rates. */
  notes: string[];
};

export type WhatIfEmployeeRow = WhatIfEmployeeInput & { delta: WhatIfFigures };

export type WhatIfResult = {
  rows: WhatIfEmployeeRow[];
  totals: { current: WhatIfFigures; draft: WhatIfFigures; delta: WhatIfFigures };
  employeeCount: number;
  changedCount: number;
  /** False when per-employee amounts were removed for the viewer. */
  perEmployeeVisible: boolean;
};

export function emptyWhatIfFigures(): WhatIfFigures {
  return { grossPay: 0, paye: 0, nisEmployee: 0, nisEmployer: 0, healthSurcharge: 0, netPay: 0 };
}

function mapFigures(
  fn: (key: keyof WhatIfFigures) => number,
): WhatIfFigures {
  const out = emptyWhatIfFigures();
  for (const key of WHAT_IF_FIGURE_KEYS) out[key] = roundToCents(fn(key));
  return out;
}

export function compareWhatIf(inputs: WhatIfEmployeeInput[]): WhatIfResult {
  const rows = inputs.map((row) => ({
    ...row,
    delta: mapFigures((key) => row.draft[key] - row.current[key]),
  }));
  // Sum in cents to avoid float drift.
  const sum = (pick: (row: WhatIfEmployeeRow) => WhatIfFigures) =>
    mapFigures(
      (key) =>
        rows.reduce((cents, row) => cents + Math.round(pick(row)[key] * 100), 0) / 100,
    );
  return {
    rows,
    totals: {
      current: sum((row) => row.current),
      draft: sum((row) => row.draft),
      delta: sum((row) => row.delta),
    },
    employeeCount: rows.length,
    changedCount: rows.filter((row) =>
      WHAT_IF_FIGURE_KEYS.some((key) => row.delta[key] !== 0),
    ).length,
    perEmployeeVisible: true,
  };
}

/** Remove per-employee rows for viewers without salary visibility. */
export function maskWhatIfResult(
  result: WhatIfResult,
  canViewSalaries: boolean,
): WhatIfResult {
  if (canViewSalaries) return result;
  return { ...result, rows: [], perEmployeeVisible: false };
}

const FIGURE_LABELS: Record<keyof WhatIfFigures, string> = {
  grossPay: "Gross",
  paye: "PAYE",
  nisEmployee: "NIS (employee)",
  nisEmployer: "NIS (employer)",
  healthSurcharge: "Health Surcharge",
  netPay: "Net",
};

/** Export table (report-export model) for a what-if result. */
export function whatIfExportTable(input: {
  periodName: string;
  result: WhatIfResult;
  currentLabels: { paye: string; nis: string; health: string };
  draftLabels: { paye: string; nis: string; health: string };
}): ReportExportTable {
  const figureColumns = (["paye", "nisEmployee", "nisEmployer", "healthSurcharge", "netPay"] as const).flatMap(
    (key) => [
      { header: `${FIGURE_LABELS[key]} – current`, key: `${key}_current`, kind: "currency" as const },
      { header: `${FIGURE_LABELS[key]} – draft`, key: `${key}_draft`, kind: "currency" as const },
      { header: `${FIGURE_LABELS[key]} – change`, key: `${key}_delta`, kind: "currency" as const },
    ],
  );
  const flatten = (
    figures: { current: WhatIfFigures; draft: WhatIfFigures; delta: WhatIfFigures },
  ) => {
    const out: Record<string, number> = {};
    for (const key of WHAT_IF_FIGURE_KEYS) {
      out[`${key}_current`] = figures.current[key];
      out[`${key}_draft`] = figures.draft[key];
      out[`${key}_delta`] = figures.delta[key];
    }
    return out;
  };
  return {
    title: "Statutory what-if",
    sheetName: "What-if",
    previewLabel: "PREVIEW ONLY — NOTHING SAVED, NO PAYSLIPS CHANGED",
    groups: {
      employeeNumber: "Employee information",
      ...Object.fromEntries(
        (["paye", "nisEmployee", "nisEmployer", "healthSurcharge", "netPay"] as const).map(
          (key) => [`${key}_current`, FIGURE_LABELS[key]],
        ),
      ),
      notes: "Notes",
    },
    emptyMessage: "Totals only: you do not have access to individual pay.",
    metadata: [
      { label: "Pay period", value: input.periodName },
      {
        label: "Current schedules",
        value: `PAYE ${input.currentLabels.paye} · NIS ${input.currentLabels.nis} · Health ${input.currentLabels.health}`,
      },
      {
        label: "Draft schedules",
        value: `PAYE ${input.draftLabels.paye} · NIS ${input.draftLabels.nis} · Health ${input.draftLabels.health}`,
      },
      ...(input.result.perEmployeeVisible
        ? []
        : [{ label: "Per-employee", value: "Hidden (no salary visibility) — totals only." }]),
    ],
    columns: [
      { header: "Employee #", key: "employeeNumber", kind: "text" as const },
      { header: "Name", key: "employeeName", kind: "text" as const },
      { header: "Category", key: "workforceCategory", kind: "text" as const },
      ...figureColumns,
      { header: "Notes", key: "notes", kind: "text" as const },
    ],
    rows: input.result.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      workforceCategory: row.workforceCategory,
      ...flatten(row),
      notes: row.notes.join(" "),
    })),
    totalsRow: {
      employeeNumber: "Total",
      employeeName: `${input.result.employeeCount} employees`,
      ...flatten(input.result.totals),
    },
  };
}
