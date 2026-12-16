import { describe, expect, it } from "vitest";
import { DEFAULT_SEVERANCE, checkSeveranceRule, severancePay } from "@/src/modules/payroll/lib/severance";

describe("severance (Retrenchment and Severance Benefits Act defaults)", () => {
  it("nine years on weekly pay: 4 × 2 weeks + 5 × 3 weeks = 23 weeks", () => {
    const result = severancePay({ rule: DEFAULT_SEVERANCE, serviceStart: "2018-01-01", lastDay: "2026-12-31", pay: { kind: "WEEKLY", weekly: 1_000 } });
    expect(result.years).toBe(9);
    expect(result.amount).toBe(23_000);
    expect(result.detail).toBe("4 years × 2 weeks + 5 years × 3 weeks at 1000.00 a week basic pay");
  });
  it("monthly pay: half a month a year, then three-quarters", () => {
    const result = severancePay({ rule: DEFAULT_SEVERANCE, serviceStart: "2020-07-01", lastDay: "2026-06-30", pay: { kind: "MONTHLY", monthly: 8_000 } });
    // 6 years: 4 × 0.5 + 2 × 0.75 = 3.5 months
    expect(result.amount).toBe(28_000);
  });
  it("part years pro rata, or whole years only", () => {
    const pro = severancePay({ rule: DEFAULT_SEVERANCE, serviceStart: "2024-01-01", lastDay: "2026-06-30", pay: { kind: "WEEKLY", weekly: 1_000 } });
    expect(pro.years).toBe(2.5);
    expect(pro.amount).toBe(5_000);
    const whole = severancePay({ rule: { ...DEFAULT_SEVERANCE, partYears: "WHOLE_YEARS" }, serviceStart: "2024-01-01", lastDay: "2026-06-30", pay: { kind: "WEEKLY", weekly: 1_000 } });
    expect(whole.amount).toBe(4_000);
  });
  it("nothing under the minimum service", () => {
    const result = severancePay({ rule: DEFAULT_SEVERANCE, serviceStart: "2026-01-15", lastDay: "2026-12-31", pay: { kind: "WEEKLY", weekly: 1_000 } });
    expect(result.amount).toBe(0);
    expect(result.reason).toMatch(/Under 12 months/);
  });
  it("a cap in weeks", () => {
    const result = severancePay({ rule: { ...DEFAULT_SEVERANCE, capWeeks: 10 }, serviceStart: "2018-01-01", lastDay: "2026-12-31", pay: { kind: "WEEKLY", weekly: 1_000 } });
    expect(result.amount).toBe(10_000);
    expect(result.detail).toMatch(/capped at 10 weeks/);
  });
  it("checks the rule", () => {
    expect(checkSeveranceRule(undefined)).toEqual({ ok: true, rule: DEFAULT_SEVERANCE });
    expect(checkSeveranceRule({ bands: [{ fromYear: 2, weeks: 2, monthShare: 0.5 }] }).ok).toBe(false);
    expect(checkSeveranceRule({ bands: [{ fromYear: 1, weeks: 3, monthShare: 0.75 }, { fromYear: 6, weeks: "4", monthShare: "1" }], capWeeks: "", taxed: false })).toEqual({
      ok: true,
      rule: { minimumMonths: 12, bands: [{ fromYear: 1, weeks: 3, monthShare: 0.75 }, { fromYear: 6, weeks: 4, monthShare: 1 }], partYears: "PRO_RATA", capWeeks: null, taxed: false },
    });
  });
});
