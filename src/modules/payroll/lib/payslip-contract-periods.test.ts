import { describe, expect, it } from "vitest";

import {
  buildPayslipContractPeriodBreakdowns,
  formatContractPeriodSalaryDetail,
  formatContractPeriodSalaryLabel,
  prorateContractSegment,
} from "@/src/modules/payroll/lib/payslip-contract-periods";
import type { ContractPaySegment } from "@/src/modules/payroll/lib/payroll-period-adjustments";

function segment(
  overrides: Partial<ContractPaySegment> &
    Pick<
      ContractPaySegment,
      "contractId" | "jobTitle" | "baseSalary" | "days" | "factor"
    >,
): ContractPaySegment {
  return {
    contractNumber: null,
    currency: "TTD",
    allowances: [],
    startDate: "2026-10-01",
    endDate: "2026-10-31",
    detail: null,
    ...overrides,
  };
}

describe("formatContractPeriodSalaryLabel", () => {
  it("includes job title without contract number", () => {
    expect(
      formatContractPeriodSalaryLabel({
        jobTitle: "Business Operations Assistant I",
        contractNumber: "CON-00043",
      }),
    ).toBe("Base salary — Business Operations Assistant I");
  });
});

describe("formatContractPeriodSalaryDetail", () => {
  it("shows day range and monthly rate", () => {
    expect(
      formatContractPeriodSalaryDetail({
        startDate: "2026-10-01",
        endDate: "2026-10-09",
        days: 9,
        periodDays: 31,
        monthlyRate: 5150,
      }),
    ).toBe("1–9 Oct 2026 · 9 of 31 days · monthly rate 5150.00");
  });
});

describe("buildPayslipContractPeriodBreakdowns", () => {
  it("allocates statutory totals by taxable weight across Hajaar-style segments", () => {
    const periods = buildPayslipContractPeriodBreakdowns({
      periodDays: 31,
      payeAmount: 400,
      nisEmployeeAmount: 100,
      healthAmount: 41.25,
      segments: [
        segment({
          contractId: "a",
          contractNumber: "CON-00043",
          jobTitle: "Business Operations Assistant I",
          baseSalary: 5150,
          startDate: "2026-10-01",
          endDate: "2026-10-09",
          days: 9,
          factor: 9 / 31,
        }),
        segment({
          contractId: "b",
          contractNumber: "CON-00044",
          jobTitle: "Clerical Assistant",
          baseSalary: 6500,
          startDate: "2026-10-19",
          endDate: "2026-10-31",
          days: 13,
          factor: 13 / 31,
        }),
      ],
    });

    expect(periods).toHaveLength(2);
    expect(periods[0]?.jobTitle).toBe("Business Operations Assistant I");
    expect(periods[1]?.jobTitle).toBe("Clerical Assistant");
    expect(periods[0]?.baseSalary).toBe(1495.16);
    expect(periods[1]?.baseSalary).toBe(2725.81);

    const payeSum =
      (periods[0]?.allocatedPaye ?? 0) + (periods[1]?.allocatedPaye ?? 0);
    const nisSum =
      (periods[0]?.allocatedNisEmployee ?? 0) +
      (periods[1]?.allocatedNisEmployee ?? 0);
    const healthSum =
      (periods[0]?.allocatedHealth ?? 0) + (periods[1]?.allocatedHealth ?? 0);

    expect(payeSum).toBe(400);
    expect(nisSum).toBe(100);
    expect(healthSum).toBe(41.25);
    expect(periods[0]!.allocatedPaye).toBeLessThan(periods[1]!.allocatedPaye);
  });

  it("stamps per-segment NIS instead of weight-allocating when provided", () => {
    const periods = buildPayslipContractPeriodBreakdowns({
      periodDays: 31,
      payeAmount: 400,
      nisEmployeeAmount: 95.3,
      nisEmployerAmount: 190.6,
      healthAmount: 41.25,
      nisBySegment: [
        {
          startDate: "2026-10-01",
          endDate: "2026-10-09",
          employeeMonthly: 21.3,
          employerMonthly: 42.6,
          classCode: "II",
          employeeWeekly: 21.3,
          employerWeekly: 42.6,
          weeksInPeriod: 1,
        },
        {
          startDate: "2026-10-19",
          endDate: "2026-10-31",
          employeeMonthly: 74,
          employerMonthly: 148,
          classCode: "IV",
          employeeWeekly: 37,
          employerWeekly: 74,
          weeksInPeriod: 2,
        },
      ],
      segments: [
        segment({
          contractId: "a",
          jobTitle: "Business Operations Assistant I",
          baseSalary: 5150,
          startDate: "2026-10-01",
          endDate: "2026-10-09",
          days: 9,
          factor: 9 / 31,
        }),
        segment({
          contractId: "b",
          jobTitle: "Clerical Assistant",
          baseSalary: 6500,
          startDate: "2026-10-19",
          endDate: "2026-10-31",
          days: 13,
          factor: 13 / 31,
        }),
      ],
    });

    expect(periods[0]?.allocatedNisEmployee).toBe(21.3);
    expect(periods[0]?.nisClassCode).toBe("II");
    expect(periods[0]?.nisEmployeeWeekly).toBe(21.3);
    expect(periods[0]?.nisWeeksInPeriod).toBe(1);
    expect(periods[1]?.allocatedNisEmployee).toBe(74);
    expect(periods[1]?.nisClassCode).toBe("IV");
    expect(periods[1]?.nisEmployeeWeekly).toBe(37);
    expect(periods[1]?.nisWeeksInPeriod).toBe(2);
    expect(
      (periods[0]?.allocatedPaye ?? 0) + (periods[1]?.allocatedPaye ?? 0),
    ).toBe(400);
  });

  it("stamps health as the weekly rate times weeks worked", () => {
    const periods = buildPayslipContractPeriodBreakdowns({
      periodDays: 31,
      payeAmount: 0,
      nisEmployeeAmount: 95.3,
      healthAmount: 24.75,
      healthWeeklyAmount: 8.25,
      nisBySegment: [
        {
          startDate: "2026-10-01",
          endDate: "2026-10-11",
          employeeMonthly: 21.3,
          employerMonthly: 42.6,
          classCode: "II",
          employeeWeekly: 21.3,
          employerWeekly: 42.6,
          weeksInPeriod: 1,
        },
        {
          startDate: "2026-10-19",
          endDate: "2026-10-31",
          employeeMonthly: 74,
          employerMonthly: 148,
          classCode: "IV",
          employeeWeekly: 37,
          employerWeekly: 74,
          weeksInPeriod: 2,
        },
      ],
      segments: [
        segment({
          contractId: "a",
          jobTitle: "Business Operations Assistant I",
          baseSalary: 5150,
          startDate: "2026-10-01",
          endDate: "2026-10-11",
          days: 11,
          factor: 11 / 31,
        }),
        segment({
          contractId: "b",
          jobTitle: "Clerical Assistant",
          baseSalary: 6500,
          startDate: "2026-10-19",
          endDate: "2026-10-31",
          days: 13,
          factor: 13 / 31,
        }),
      ],
    });

    expect(periods[0]?.allocatedHealth).toBe(8.25);
    expect(periods[1]?.allocatedHealth).toBe(16.5);
  });
});

describe("prorateContractSegment", () => {
  it("makes the lines add up to the pro-rated monthly total (joiner on 7 Dec)", () => {
    const prorated = prorateContractSegment(
      segment({
        contractId: "k",
        contractNumber: "CON-00048",
        jobTitle: "Manager",
        baseSalary: 29_800,
        startDate: "2026-12-07",
        endDate: "2026-12-31",
        days: 25,
        factor: 25 / 31,
        allowances: [
          { label: "Travelling", amount: 2_500, frequency: "Monthly", isTaxable: true },
          { label: "Phone Allowance", amount: 700, frequency: "Monthly", isTaxable: true },
        ],
      }),
    );

    expect(prorated.grossPay).toBe(26_612.9);
    expect(prorated.baseSalary).toBe(24_032.25);
    expect(prorated.allowances.map((a) => a.proratedAmount)).toEqual([
      2_016.13, 564.52,
    ]);
    expect(prorated.allowances.map((a) => a.monthlyAmount)).toEqual([2_500, 700]);
    expect(prorated.allowancesTotal).toBe(2_580.65);
    expect(prorated.taxableEarnings).toBe(26_612.9);
  });
});
