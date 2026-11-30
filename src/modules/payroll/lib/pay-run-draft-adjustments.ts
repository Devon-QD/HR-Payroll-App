import { roundToCents } from "@/src/modules/payroll/lib/money";

/**
 * Pure helpers for the draft REGULAR pay-run Adjustments grid
 * (Salary / OT / Bonus / Commission / Additional deduction).
 *
 * Salary is a period-only override: stored as OTHER_EARNING delta vs contract
 * baseSalary. Additional deduction maps to OTHER_DEDUCTION. Neither touches
 * the employment contract master.
 */

export const DRAFT_ADJUSTMENT_CODES = [
  "SALARY",
  "OVERTIME",
  "BONUS",
  "COMMISSION",
  "ADDITIONAL_DEDUCTION",
] as const;

export type DraftAdjustmentCode = (typeof DRAFT_ADJUSTMENT_CODES)[number];

export const DRAFT_ADJUSTMENT_LABELS: Record<DraftAdjustmentCode, string> = {
  SALARY: "Salary",
  OVERTIME: "OT",
  BONUS: "Bonus",
  COMMISSION: "Commission",
  ADDITIONAL_DEDUCTION: "Deduct",
};

export const DRAFT_ADJUSTMENT_FULL_LABELS: Record<DraftAdjustmentCode, string> =
  {
    SALARY: "Period salary (override)",
    OVERTIME: "Overtime",
    BONUS: "Bonus",
    COMMISSION: "Commission",
    ADDITIONAL_DEDUCTION: "Additional deduction",
  };

/** Line-item codes that are stored 1:1 with the grid column code. */
export const DRAFT_VARIABLE_EARNING_CODES = [
  "OVERTIME",
  "BONUS",
  "COMMISSION",
] as const;

export type DraftVariableEarningCode =
  (typeof DRAFT_VARIABLE_EARNING_CODES)[number];

export const DRAFT_VARIABLE_EARNING_LABELS: Record<
  DraftVariableEarningCode,
  string
> = {
  OVERTIME: "Overtime",
  BONUS: "Bonus",
  COMMISSION: "Commission",
};

/** Stable label for the grid-managed period salary override line. */
export const PERIOD_SALARY_OVERRIDE_LABEL =
  "Salary adjustment (period override)";

export const PERIOD_SALARY_OVERRIDE_NOTES =
  "Draft adjustments · period salary override";

/** Stable label for the grid-managed additional deduction line. */
export const ADDITIONAL_DEDUCTION_LABEL = "Additional deduction";

export const ADDITIONAL_DEDUCTION_NOTES =
  "Draft adjustments · additional deduction";

export function isDraftVariableEarningCode(
  code: string,
): code is DraftVariableEarningCode {
  return (DRAFT_VARIABLE_EARNING_CODES as readonly string[]).includes(code);
}

export function isDraftPeriodSalaryOverrideLine(line: {
  code: string;
  label: string;
  notes?: string | null;
}): boolean {
  if (line.code !== "OTHER_EARNING") return false;
  if (line.label === PERIOD_SALARY_OVERRIDE_LABEL) return true;
  return (line.notes ?? "").includes("period salary override");
}

export function isDraftAdditionalDeductionLine(line: {
  code: string;
  label: string;
  notes?: string | null;
}): boolean {
  if (line.code !== "OTHER_DEDUCTION") return false;
  if (line.label === ADDITIONAL_DEDUCTION_LABEL) return true;
  return (line.notes ?? "").includes("additional deduction");
}

/**
 * Desired period salary → OTHER_EARNING delta vs contract base.
 * `null` desired (blank cell) or delta of 0 → clear the override line.
 */
export function periodSalaryOverrideDelta(
  contractBaseSalary: number,
  desiredPeriodSalary: number | null,
): number | null {
  if (desiredPeriodSalary == null) return null;
  if (!Number.isFinite(desiredPeriodSalary) || desiredPeriodSalary < 0) {
    return null;
  }
  const base = Number.isFinite(contractBaseSalary) ? contractBaseSalary : 0;
  const delta =
    roundToCents((desiredPeriodSalary - base));
  return delta === 0 ? null : delta;
}

/** Contract base + stored override delta → amount shown in the Salary cell. */
export function effectivePeriodSalary(
  contractBaseSalary: number,
  overrideDelta: number | null | undefined,
): number {
  const base = Number.isFinite(contractBaseSalary) ? contractBaseSalary : 0;
  const delta =
    overrideDelta != null && Number.isFinite(overrideDelta) ? overrideDelta : 0;
  return roundToCents((base + delta));
}

export function draftAdjustmentFieldName(
  code: DraftAdjustmentCode,
  payslipId: string,
): string {
  return `${code}__${payslipId}`;
}

export function parseDraftAdjustmentFieldName(
  key: string,
): { code: DraftAdjustmentCode; payslipId: string } | null {
  const match =
    /^(SALARY|OVERTIME|BONUS|COMMISSION|ADDITIONAL_DEDUCTION)__(.+)$/.exec(
      key,
    );
  if (!match) return null;
  return {
    code: match[1] as DraftAdjustmentCode,
    payslipId: match[2],
  };
}

/**
 * Parse a display money string (`TTD 1,234.50` / `1,234.50`) or raw number
 * into a dense grid input value. Empty / zero → blank unless `keepZero`
 * (Salary can legitimately be 0.00 as a full period reduction).
 */
export function formatDraftAdjustmentAmount(
  amount: number | string | null | undefined,
  options?: { keepZero?: boolean },
): string {
  const keepZero = options?.keepZero === true;
  if (amount == null || amount === "") return "";
  if (typeof amount === "number") {
    if (!Number.isFinite(amount)) return "";
    if (amount === 0 && !keepZero) return "";
    return amount.toFixed(2);
  }
  const cleaned = amount.replace(/[^0-9.-]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === "." || cleaned === "-.") {
    return "";
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return "";
  if (value === 0 && !keepZero) return "";
  return value.toFixed(2);
}

/**
 * Normalize typed cell values for dirty comparison.
 * Blank, 0, and 0.00 all collapse to "" unless `keepZero`.
 */
export function normalizeDraftAdjustmentInput(
  raw: string,
  options?: { keepZero?: boolean },
): string {
  const keepZero = options?.keepZero === true;
  const trimmed = raw.trim();
  if (trimmed === "") return "";
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return "";
  if (value === 0 && !keepZero) return "";
  return value.toFixed(2);
}

function normalizeForDraftField(key: string, raw: string): string {
  const parsed = parseDraftAdjustmentFieldName(key);
  return normalizeDraftAdjustmentInput(raw, {
    keepZero: parsed?.code === "SALARY",
  });
}

export function formatEmployeeIdentityLabel(
  employeeNumber: string,
  employeeName: string,
): string {
  const code = employeeNumber.trim();
  const name = employeeName.trim();
  if (!code) return name;
  if (!name) return `[${code}]`;
  return `[${code}] ${name}`;
}

export function draftAdjustmentsExpandedStorageKey(runId: string): string {
  return `payroll:pay-run-draft-adjustments-expanded:${runId}`;
}

/** `null` means no preference stored (default collapsed). */
export function readDraftAdjustmentsExpanded(runId: string): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(
      draftAdjustmentsExpandedStorageKey(runId),
    );
    if (raw === "1" || raw === "true") return true;
    if (raw === "0" || raw === "false") return false;
    return null;
  } catch {
    return null;
  }
}

export function writeDraftAdjustmentsExpanded(
  runId: string,
  expanded: boolean,
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      draftAdjustmentsExpandedStorageKey(runId),
      expanded ? "1" : "0",
    );
  } catch {
    // Ignore quota / private-mode failures.
  }
}

export type DraftAdjustmentCell = {
  row: number;
  col: number;
};

/**
 * Spreadsheet-style focus move: Tab/Shift+Tab across columns then rows;
 * Enter/Shift+Enter down/up within the same column.
 */
export function nextDraftAdjustmentCell(
  current: DraftAdjustmentCell,
  rowCount: number,
  colCount: number,
  key: "Tab" | "Enter",
  shiftKey: boolean,
): DraftAdjustmentCell | null {
  if (rowCount <= 0 || colCount <= 0) return null;

  let { row, col } = current;

  if (key === "Tab") {
    if (shiftKey) {
      col -= 1;
      if (col < 0) {
        col = colCount - 1;
        row -= 1;
      }
    } else {
      col += 1;
      if (col >= colCount) {
        col = 0;
        row += 1;
      }
    }
  } else if (shiftKey) {
    row -= 1;
  } else {
    row += 1;
  }

  if (row < 0 || row >= rowCount || col < 0 || col >= colCount) {
    return null;
  }

  return { row, col };
}

export function countDirtyDraftAdjustmentRows(
  baselines: ReadonlyMap<string, string>,
  edits: ReadonlyMap<string, string>,
): number {
  const dirtyPayslipIds = new Set<string>();

  for (const [key, baseline] of baselines) {
    const edited = edits.has(key) ? edits.get(key)! : baseline;
    const left = normalizeForDraftField(key, baseline);
    const right = normalizeForDraftField(key, edited);
    if (left === right) continue;
    const parsed = parseDraftAdjustmentFieldName(key);
    if (parsed) dirtyPayslipIds.add(parsed.payslipId);
  }

  for (const [key, edited] of edits) {
    if (baselines.has(key)) continue;
    if (normalizeForDraftField(key, edited) === "") continue;
    const parsed = parseDraftAdjustmentFieldName(key);
    if (parsed) dirtyPayslipIds.add(parsed.payslipId);
  }

  return dirtyPayslipIds.size;
}
