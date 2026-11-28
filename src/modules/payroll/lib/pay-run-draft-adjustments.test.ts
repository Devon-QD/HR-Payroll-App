import { describe, expect, it } from "vitest";

import {
  countDirtyDraftAdjustmentRows,
  draftAdjustmentFieldName,
  effectivePeriodSalary,
  formatDraftAdjustmentAmount,
  formatEmployeeIdentityLabel,
  isDraftAdditionalDeductionLine,
  isDraftPeriodSalaryOverrideLine,
  nextDraftAdjustmentCell,
  normalizeDraftAdjustmentInput,
  parseDraftAdjustmentFieldName,
  periodSalaryOverrideDelta,
  PERIOD_SALARY_OVERRIDE_LABEL,
  ADDITIONAL_DEDUCTION_LABEL,
} from "@/src/modules/payroll/lib/pay-run-draft-adjustments";

describe("pay-run draft adjustments helpers", () => {
  it("formats employee identity as [code] name", () => {
    expect(formatEmployeeIdentityLabel("E001", "Ada Lovelace")).toBe(
      "[E001] Ada Lovelace",
    );
    expect(formatEmployeeIdentityLabel("  ", "Ada")).toBe("Ada");
    expect(formatEmployeeIdentityLabel("E001", "")).toBe("[E001]");
  });

  it("formats amounts with blanks for zero", () => {
    expect(formatDraftAdjustmentAmount(12.5)).toBe("12.50");
    expect(formatDraftAdjustmentAmount(0)).toBe("");
    expect(formatDraftAdjustmentAmount(null)).toBe("");
    expect(formatDraftAdjustmentAmount("3")).toBe("3.00");
    expect(formatDraftAdjustmentAmount("TTD 1,234.50")).toBe("1234.50");
    expect(formatDraftAdjustmentAmount("TTD 0.00")).toBe("");
  });

  it("keeps zero when formatting salary amounts", () => {
    expect(formatDraftAdjustmentAmount(0, { keepZero: true })).toBe("0.00");
    expect(formatDraftAdjustmentAmount("TTD 0.00", { keepZero: true })).toBe(
      "0.00",
    );
  });

  it("normalizes typed input for dirty comparison", () => {
    expect(normalizeDraftAdjustmentInput("")).toBe("");
    expect(normalizeDraftAdjustmentInput("0")).toBe("");
    expect(normalizeDraftAdjustmentInput("0.00")).toBe("");
    expect(normalizeDraftAdjustmentInput(" 12.5 ")).toBe("12.50");
    expect(normalizeDraftAdjustmentInput("0", { keepZero: true })).toBe(
      "0.00",
    );
  });

  it("round-trips field names including salary and deduction", () => {
    const bonus = draftAdjustmentFieldName("BONUS", "slip-1");
    expect(bonus).toBe("BONUS__slip-1");
    expect(parseDraftAdjustmentFieldName(bonus)).toEqual({
      code: "BONUS",
      payslipId: "slip-1",
    });
    expect(parseDraftAdjustmentFieldName("SALARY__slip-9")).toEqual({
      code: "SALARY",
      payslipId: "slip-9",
    });
    expect(
      parseDraftAdjustmentFieldName("ADDITIONAL_DEDUCTION__slip-9"),
    ).toEqual({
      code: "ADDITIONAL_DEDUCTION",
      payslipId: "slip-9",
    });
    expect(parseDraftAdjustmentFieldName("OTHER__x")).toBeNull();
  });

  it("moves focus Tab/Enter like a dense grid", () => {
    expect(
      nextDraftAdjustmentCell({ row: 0, col: 0 }, 2, 5, "Tab", false),
    ).toEqual({ row: 0, col: 1 });
    expect(
      nextDraftAdjustmentCell({ row: 0, col: 4 }, 2, 5, "Tab", false),
    ).toEqual({ row: 1, col: 0 });
    expect(
      nextDraftAdjustmentCell({ row: 1, col: 0 }, 2, 5, "Tab", true),
    ).toEqual({ row: 0, col: 4 });
    expect(
      nextDraftAdjustmentCell({ row: 0, col: 1 }, 2, 5, "Enter", false),
    ).toEqual({ row: 1, col: 1 });
    expect(
      nextDraftAdjustmentCell({ row: 1, col: 1 }, 2, 5, "Enter", false),
    ).toBeNull();
  });

  it("maps period salary override to an OTHER_EARNING delta", () => {
    expect(periodSalaryOverrideDelta(5000, 5000)).toBeNull();
    expect(periodSalaryOverrideDelta(5000, null)).toBeNull();
    expect(periodSalaryOverrideDelta(5000, 4500)).toBe(-500);
    expect(periodSalaryOverrideDelta(5000, 5200.555)).toBe(200.56);
    expect(periodSalaryOverrideDelta(5000, 0)).toBe(-5000);
    expect(effectivePeriodSalary(5000, -500)).toBe(4500);
    expect(effectivePeriodSalary(5000, null)).toBe(5000);
  });

  it("identifies grid-managed salary and deduction lines", () => {
    expect(
      isDraftPeriodSalaryOverrideLine({
        code: "OTHER_EARNING",
        label: PERIOD_SALARY_OVERRIDE_LABEL,
      }),
    ).toBe(true);
    expect(
      isDraftPeriodSalaryOverrideLine({
        code: "OTHER_EARNING",
        label: "Salary adjustment (reduction)",
        notes: "July overpayment",
      }),
    ).toBe(false);
    expect(
      isDraftAdditionalDeductionLine({
        code: "OTHER_DEDUCTION",
        label: ADDITIONAL_DEDUCTION_LABEL,
      }),
    ).toBe(true);
    expect(
      isDraftAdditionalDeductionLine({
        code: "OTHER_DEDUCTION",
        label: "Overpayment recovery",
      }),
    ).toBe(false);
  });

  it("counts dirty rows by payslip, not by cell", () => {
    const baselines = new Map([
      ["SALARY__a", "5000.00"],
      ["OVERTIME__a", ""],
      ["BONUS__a", "10.00"],
      ["COMMISSION__a", ""],
      ["ADDITIONAL_DEDUCTION__a", ""],
      ["SALARY__b", "3000.00"],
      ["OVERTIME__b", ""],
      ["BONUS__b", ""],
      ["COMMISSION__b", ""],
      ["ADDITIONAL_DEDUCTION__b", ""],
    ]);
    const edits = new Map([
      ["BONUS__a", "12"],
      ["OVERTIME__a", "1"],
      ["BONUS__b", "0"],
    ]);
    expect(countDirtyDraftAdjustmentRows(baselines, edits)).toBe(1);

    edits.set("OVERTIME__b", "5");
    expect(countDirtyDraftAdjustmentRows(baselines, edits)).toBe(2);

    edits.set("SALARY__a", "4500");
    edits.set("ADDITIONAL_DEDUCTION__b", "25");
    expect(countDirtyDraftAdjustmentRows(baselines, edits)).toBe(2);
  });
});
