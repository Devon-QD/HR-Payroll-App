import { describe, expect, it } from "vitest";

import { coverageProblem, waitsForContractOrSalary } from "./left-out";
import { resolveContractPaySegments, salaryOn } from "./payroll-period-adjustments";
import { evaluatePayrollReadiness, SALARY_UNKNOWN, SALARY_ZERO } from "./payroll-readiness";
import { planSalaryChange } from "./salary-change";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const TODAY = "2026-12-13";
const unknown = { start: "2026-09-07", end: null, salary: null, steps: [] };
const known = { start: "2026-01-01", end: null, salary: 6000, steps: [] };

describe("entering and changing a salary", () => {
  it("enters an unknown salary from the start of the contract only", () => {
    expect(planSalaryChange(unknown, { from: "2026-09-07", salary: 6000 }, TODAY)).toEqual({ ok: true, before: null, latest: 6000, steps: [{ from: "2026-09-07", baseSalary: 6000, kind: "ENTERED" }] });
    expect(planSalaryChange(unknown, { from: "2026-10-01", salary: 6000 }, TODAY)).toMatchObject({ ok: false, field: "from" });
  });
  it("keeps what the contract said before the first change", () => {
    expect(planSalaryChange(known, { from: "2026-10-16", salary: 7000 }, TODAY)).toEqual({
      ok: true, before: 6000, latest: 7000,
      steps: [{ from: "2026-01-01", baseSalary: 6000, kind: "CARRIED" }, { from: "2026-10-16", baseSalary: 7000, kind: "CHANGED" }],
    });
  });
  it("keeps a later salary as the latest when an earlier day is corrected", () => {
    const steps = [{ from: "2026-01-01", baseSalary: 6000 }, { from: "2026-10-01", baseSalary: 7000 }];
    expect(planSalaryChange({ ...known, salary: 7000, steps }, { from: "2026-06-01", salary: 6500 }, TODAY)).toMatchObject({ ok: true, before: 6000, latest: 7000 });
  });
  it("refuses a future day, a day outside the contract, the same salary and nonsense amounts", () => {
    for (const change of [{ from: "2026-12-14", salary: 7000 }, { from: "2025-12-31", salary: 7000 }, { from: "2026-10-01", salary: 6000 }, { from: "2026-10-01", salary: 0 }, { from: "2026-10-01", salary: -1 }, { from: "2026-10-01", salary: Number.NaN }, { from: "2026-10-01", salary: 70.005 }]) {
      expect(planSalaryChange(known, change, TODAY).ok, JSON.stringify(change)).toBe(false);
    }
    expect(planSalaryChange({ ...known, end: "2026-09-30" }, { from: "2026-10-01", salary: 7000 }, TODAY).ok).toBe(false);
    expect(planSalaryChange(known, { from: "2026-10-01", salary: 6541.33 }, TODAY).ok).toBe(true);
  });
});

describe("pay for a month with dated salaries", () => {
  const contract = { id: "c", contractNumber: null, isCurrent: true, status: "ACTIVE", startDate: day("2026-01-01"), endDate: null, terminationDate: null, jobTitle: "Clerk", currency: "TTD", allowances: [] };
  const october = { periodStart: day("2026-10-01"), periodEnd: day("2026-10-31"), employeeHireDate: day("2026-01-01"), employeeTerminationDate: null };
  const steps = [{ from: "2026-10-16", baseSalary: 9300 }, { from: "2026-01-01", baseSalary: 6200 }];

  it("splits the month on the day it changed", () => {
    const { segments } = resolveContractPaySegments({ ...october, contracts: [{ ...contract, baseSalary: 9300, salarySteps: steps }] });
    expect(segments.map((s) => [s.startDate, s.endDate, s.days, s.baseSalary])).toEqual([["2026-10-01", "2026-10-15", 15, 6200], ["2026-10-16", "2026-10-31", 16, 9300]]);
  });
  it("does not split a month the change is outside of, or a contract without dates", () => {
    const november = { ...october, periodStart: day("2026-11-01"), periodEnd: day("2026-11-30") };
    const dated = resolveContractPaySegments({ ...november, contracts: [{ ...contract, baseSalary: 9300, salarySteps: steps }] });
    expect(dated.segments).toHaveLength(1);
    expect(dated).toEqual(resolveContractPaySegments({ ...november, contracts: [{ ...contract, baseSalary: 9300 }] }));
  });
  it("says a day is unknown instead of treating it as zero", () => {
    const { segments } = resolveContractPaySegments({ ...october, contracts: [{ ...contract, baseSalary: null }] });
    expect(segments[0]!.salaryUnknown).toBe(true);
    expect(salaryOn({ baseSalary: 7000, salarySteps: [{ from: "2026-02-01", baseSalary: 7000 }] }, "2026-01-31")).toBeNull();
  });
  it("tells unknown and zero apart in payroll readiness", () => {
    const base = { hasCurrentContract: true, nisNumber: "1", birNumber: "1", paymentMethod: "CASH" as const, bankAccounts: [], exemptFromNis: true, exemptFromPaye: true, exemptFromHealthSurcharge: true, workforceCategory: "EMPLOYEE", hasProfile: true };
    const issues = (baseSalary: number | null) => evaluatePayrollReadiness({ ...base, baseSalary } as Parameters<typeof evaluatePayrollReadiness>[0]).blockingIssues;
    expect(issues(null)).toContain(SALARY_UNKNOWN);
    expect(issues(0)).toContain(SALARY_ZERO);
  });
});

describe("who can't be paid for a period", () => {
  const period = { periodStart: day("2026-10-01"), periodEnd: day("2026-10-31") };
  const row = { status: "ACTIVE", startDate: day("2026-09-07"), endDate: null, terminationDate: null, baseSalary: 100 as number | null, salarySteps: [] };
  it("names a missing contract, a later one, and a missing salary", () => {
    expect(coverageProblem([row], period)).toBeNull();
    expect(coverageProblem([{ ...row, baseSalary: null }], period)).toBe(SALARY_UNKNOWN);
    expect(coverageProblem([], period)).toBe("No contract covers this period.");
    expect(coverageProblem([{ ...row, status: "DRAFT" }], period)).toBe("No contract covers this period.");
    expect(coverageProblem([{ ...row, startDate: day("2026-11-02") }], period)).toContain("after this period");
  });
  it("only waits quietly for a contract or a salary", () => {
    expect(waitsForContractOrSalary(["Salary not known for 1 Oct 2026 to 31 Oct 2026."])).toBe(true);
    expect(waitsForContractOrSalary(["Salary not known for 1 Oct 2026.", "NIS number missing."])).toBe(false);
    expect(waitsForContractOrSalary([])).toBe(false);
  });
});
