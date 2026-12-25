import { describe, expect, it } from "vitest";

import { TT_PAYE_2026_CONFIG } from "./statutory-test-values.fixture";

import { TT_HEALTH_SURCHARGE_2026 } from "./health-surcharge";
import { TT_NIS_2026_CLASSES } from "./nis-seed-data";
import {
  applyFixedBankAllocations,
  assemblePayslipPreview,
  distributeNetToBanks,
  formatPayslipPeriodLabel,
  getPreviousPayslipPeriod,
  isPayslipEarningsTableLine,
  maskAccountNumber,
  notesForPayslipDisplay,
  payslipLineDetailForDisplay,
  PAYSLIP_PREVIEW_CAVEAT_NOTES,
  payslipPeriodToAsOfDate,
  resolveDefaultLivePayslipPeriod,
  toMonthlyPeriodAmount,
  formatPayslipHeaderDate,
  payslipDeductionLabelForDisplay,
  payslipDeductionsForDisplay,
  payslipDisplayedNetPay,
  payslipEmployerNameForDisplay,
  payslipNetPayBank,
  payslipAccountEndingLabel,
  payslipRemainderAccountMask,
  payslipLineSecondaryForDisplay,
  payslipPaidDaysLabel,
  payslipPayPeriodLabel,
  payslipReferenceFromSnapshot,
  payslipDisplayedDeductionTotal,
  TURHC_REGISTERED_NAME,
} from "./payslip-preview";

describe("toMonthlyPeriodAmount", () => {
  it("passes monthly amounts through", () => {
    expect(toMonthlyPeriodAmount(30_000, "Monthly")).toBe(30_000);
    expect(toMonthlyPeriodAmount(500, "MONTHLY")).toBe(500);
  });

  it("annualises weekly and biweekly allowances", () => {
    expect(toMonthlyPeriodAmount(100, "WEEKLY")).toBe(
      Math.round(((100 * 52) / 12) * 100) / 100,
    );
    expect(toMonthlyPeriodAmount(200, "BIWEEKLY")).toBe(
      Math.round(((200 * 26) / 12) * 100) / 100,
    );
  });

  it("skips one-time amounts", () => {
    expect(toMonthlyPeriodAmount(5_000, "ONE_TIME")).toBe(0);
  });
});

describe("maskAccountNumber", () => {
  it("masks all but the last four digits", () => {
    expect(maskAccountNumber("1234567890")).toBe("••••7890");
  });
});

describe("payslip periods", () => {
  it("uses the previous Trinidad calendar month", () => {
    expect(getPreviousPayslipPeriod(new Date(Date.UTC(2026, 6, 16, 12)))).toBe(
      "2026-06",
    );
    expect(getPreviousPayslipPeriod(new Date(Date.UTC(2026, 0, 5, 12)))).toBe(
      "2025-12",
    );
  });

  it("defaults live preview to the current month when coverage starts after the previous month", () => {
    expect(
      resolveDefaultLivePayslipPeriod({
        referenceDate: new Date(Date.UTC(2026, 6, 17, 12)),
        coverageStartDate: "2026-07-01",
      }),
    ).toBe("2026-07");
    expect(
      resolveDefaultLivePayslipPeriod({
        referenceDate: new Date(Date.UTC(2026, 6, 17, 12)),
        coverageStartDate: "2026-06-02",
      }),
    ).toBe("2026-06");
  });

  it("parses a period as the end of that month", () => {
    expect(payslipPeriodToAsOfDate("2026-06")?.toISOString()).toBe(
      "2026-06-30T12:00:00.000Z",
    );
    expect(payslipPeriodToAsOfDate("2026-13")).toBeNull();
  });

  it("formats period labels for the payslip title", () => {
    expect(formatPayslipPeriodLabel("2026-06")).toBe("June 2026");
  });
});

describe("applyFixedBankAllocations", () => {
  it("treats secondary fixed amounts as deductions and remainder to primary", () => {
    const { deductions, lines, primaryRemainder, warnings } =
      applyFixedBankAllocations({
        availableAfterStatutory: 10_000,
        accounts: [
          {
            bankName: "Primary Bank",
            accountNumber: "111122223333",
            amount: null,
            isPrimary: true,
          },
          {
            bankName: "Secondary Bank",
            accountNumber: "999988887777",
            amount: 2_000,
            isPrimary: false,
          },
        ],
      });

    expect(warnings).toEqual([]);
    expect(deductions).toEqual([
      {
        code: "PAYMENT_ALLOCATION",
        label: "Bank transfer — Secondary Bank",
        amount: 2_000,
        detail: "••••7777",
      },
    ]);
    expect(primaryRemainder).toBe(8_000);
    expect(lines).toEqual([
      {
        bankName: "Secondary Bank",
        accountNumberMasked: "••••7777",
        amount: 2_000,
        kind: "FIXED",
        accountType: null,
        settlementMethod: "ACH",
      },
      {
        bankName: "Primary Bank",
        accountNumberMasked: "••••3333",
        amount: 8_000,
        kind: "REMAINDER",
        accountType: null,
        settlementMethod: "ACH",
      },
    ]);
  });

  it("labels manual destinations clearly without a fake account mask", () => {
    const { deductions, lines } = applyFixedBankAllocations({
      availableAfterStatutory: 10_000,
      accounts: [
        {
          bankName: "Primary Bank",
          accountNumber: "111122223333",
          amount: null,
          isPrimary: true,
        },
        {
          bankName: "PSCU Credit Union",
          accountNumber: "MANUAL",
          amount: 9_300,
          isPrimary: false,
          settlementMethod: "MANUAL",
        },
      ],
    });

    expect(deductions).toEqual([
      {
        code: "PAYMENT_ALLOCATION",
        label: "Manual payment — PSCU Credit Union",
        amount: 9_300,
        detail: "Paid outside ACH",
      },
    ]);
    expect(lines[0]).toMatchObject({
      bankName: "PSCU Credit Union",
      amount: 9_300,
      kind: "FIXED",
      settlementMethod: "MANUAL",
      accountNumberMasked: "",
    });
  });

  it("clamps when fixed amounts exceed available pay", () => {
    const { deductions, lines, primaryRemainder, warnings } =
      applyFixedBankAllocations({
        availableAfterStatutory: 1_000,
        accounts: [
          {
            bankName: "Primary Bank",
            accountNumber: "1111",
            amount: null,
            isPrimary: true,
          },
          {
            bankName: "Secondary Bank",
            accountNumber: "2222",
            amount: 1_500,
            isPrimary: false,
          },
        ],
      });

    expect(warnings.length).toBe(1);
    expect(deductions[0]?.amount).toBe(1_000);
    expect(lines.find((line) => line.kind === "FIXED")?.amount).toBe(1_000);
    expect(primaryRemainder).toBe(0);
    expect(lines.find((line) => line.kind === "REMAINDER")?.amount).toBe(0);
  });
});

describe("distributeNetToBanks", () => {
  it("delegates to applyFixedBankAllocations", () => {
    const { lines, warnings } = distributeNetToBanks({
      netPay: 10_000,
      accounts: [
        {
          bankName: "Primary Bank",
          accountNumber: "111122223333",
          amount: null,
          isPrimary: true,
        },
        {
          bankName: "Secondary Bank",
          accountNumber: "999988887777",
          amount: 2_000,
          isPrimary: false,
        },
      ],
    });

    expect(warnings).toEqual([]);
    expect(lines).toEqual([
      {
        bankName: "Secondary Bank",
        accountNumberMasked: "••••7777",
        amount: 2_000,
        kind: "FIXED",
        accountType: null,
        settlementMethod: "ACH",
      },
      {
        bankName: "Primary Bank",
        accountNumberMasked: "••••3333",
        amount: 8_000,
        kind: "REMAINDER",
        accountType: null,
        settlementMethod: "ACH",
      },
    ]);
  });
});

describe("notesForPayslipDisplay", () => {
  it("keeps preview caveats for live previews", () => {
    const notes = [
      ...PAYSLIP_PREVIEW_CAVEAT_NOTES,
      "NIS: earnings below Class I floor — no employee contribution.",
    ];

    expect(notesForPayslipDisplay(notes, false)).toEqual(notes);
  });

  it("strips preview caveats from posted slips but keeps factual notes", () => {
    const notes = [
      ...PAYSLIP_PREVIEW_CAVEAT_NOTES,
      "NIS: earnings below Class I floor — no employee contribution.",
      "Health Surcharge exempt (age).",
    ];

    expect(notesForPayslipDisplay(notes, true)).toEqual([
      "NIS: earnings below Class I floor — no employee contribution.",
      "Health Surcharge exempt (age).",
    ]);
  });
});

describe("payslipLineDetailForDisplay", () => {
  it("hides override and internal PAYE estimate details", () => {
    expect(
      payslipLineDetailForDisplay(
        "Override · August 2026 in-house payroll worksheet — master PAYE applied to remaining open periods.",
      ),
    ).toBeNull();
    expect(payslipLineDetailForDisplay("Tax-year estimate 1482.44")).toBeNull();
    expect(
      payslipLineDetailForDisplay("Class XVI · 169.50/wk × 5"),
    ).toBe("Class XVI · 169.50/wk × 5");
  });
});

describe("isPayslipEarningsTableLine", () => {
  it("keeps multiple base-salary lines visible when a month has split contracts", () => {
    const earnings = [
      {
        label: "Base salary — Business Operations Assistant I",
        amount: 1495.05,
        detail: "1–9 Oct 2026 · 9 of 31 days · monthly rate 5150.00",
      },
      {
        label: "Base salary — Clerical Assistant",
        amount: 2726.1,
        detail: "19–31 Oct 2026 · 13 of 31 days · monthly rate 6500.00",
      },
      { label: "Travelling", amount: 200 },
    ];

    expect(isPayslipEarningsTableLine(earnings[0]!, earnings)).toBe(true);
    expect(isPayslipEarningsTableLine(earnings[1]!, earnings)).toBe(true);
    expect(isPayslipEarningsTableLine(earnings[2]!, earnings)).toBe(false);
  });

  it("hides a single base-salary line from the earnings table", () => {
    const earnings = [
      { label: "Base salary — Engineer", amount: 30_000 },
      { label: "Bonus", amount: 500 },
    ];
    expect(isPayslipEarningsTableLine(earnings[0]!, earnings)).toBe(false);
    expect(isPayslipEarningsTableLine(earnings[1]!, earnings)).toBe(true);
  });
});

describe("assemblePayslipPreview", () => {
  it("computes TTD 30,000 monthly stub: NIS by Mondays, PAYE 5,496.46, Health by contribution weeks", () => {
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-1",
        employeeNumber: "E-100",
        displayName: "Alex Example",
        dateOfBirth: "1990-01-15",
        nisNumber: "NIS-123456",
        birNumber: "BIR-789012",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "BANK_TRANSFER",
      asOf: new Date("2026-07-16T12:00:00.000Z"),
      earnings: [
        {
          label: "Base salary — Engineer",
          amount: 30_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
      ],
      bankAccounts: [
        {
          bankName: "Republic Bank",
          accountNumber: "1234567890",
          amount: null,
          isPrimary: true,
        },
        {
          bankName: "Unit Trust",
          accountNumber: "99887766",
          amount: 500,
          isPrimary: false,
        },
      ],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.employee.nisNumber).toBe("NIS-123456");
    expect(preview.employee.birNumber).toBe("BIR-789012");

    expect(preview.period.label).toBe("July 2026");
    expect(preview.baseSalary).toBe(30_000);
    expect(preview.allowancesTotal).toBe(0);
    expect(preview.grossPay).toBe(30_000);
    expect(preview.monthlyTaxableEarnings).toBe(30_000);

    // July 2026 has 4 Mondays → NIS weekly × 4
    expect(preview.nis?.classCode).toBe("XVI");
    expect(preview.nis?.weeksInPeriod).toBe(4);
    expect(preview.nis?.employeeMonthly).toBe(678);
    expect(preview.nis?.employerMonthly).toBe(1_356);

    expect(preview.paye?.monthlyPaye).toBe(5_496.46);
    expect(preview.health?.periodAmount).toBe(33);
    expect(preview.health?.weeksInPeriod).toBe(4);

    const statutoryTotal = 678 + 5_496.46 + 33;

    expect(preview.totalDeductions).toBe(statutoryTotal + 500);
    expect(preview.netPay).toBe(
      Math.round((30_000 - statutoryTotal - 500) * 100) / 100,
    );

    expect(preview.deductions.map((line) => line.label)).toEqual([
      "NIS (employee)",
      "PAYE (income tax)",
      "Health Surcharge",
      "Bank transfer — Unit Trust",
    ]);

    expect(preview.deductions.find((line) => line.label.includes("Unit Trust")))
      .toEqual(
        expect.objectContaining({
          amount: 500,
          detail: "••••7766",
        }),
      );

    expect(preview.employerContributions).toEqual([
      expect.objectContaining({
        label: "NIS (employer)",
        amount: 1_356,
      }),
    ]);

    expect(preview.bankDistribution).toEqual([
      {
        bankName: "Unit Trust",
        accountNumberMasked: "••••7766",
        amount: 500,
        kind: "FIXED",
        accountType: null,
        settlementMethod: "ACH",
      },
      {
        bankName: "Republic Bank",
        accountNumberMasked: "••••7890",
        amount: preview.netPay,
        kind: "REMAINDER",
        accountType: null,
        settlementMethod: "ACH",
      },
    ]);
  });

  it("uses 5 Mondays for August 2026 NIS and Health amounts", () => {
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-aug",
        employeeNumber: "E-108",
        displayName: "August Example",
        dateOfBirth: "1990-01-15",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "CASH",
      asOf: new Date("2026-08-15T12:00:00.000Z"),
      earnings: [
        {
          label: "Base salary",
          amount: 30_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
      ],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.period.label).toBe("August 2026");
    expect(preview.nis?.weeksInPeriod).toBe(5);
    expect(preview.nis?.employeeMonthly).toBe(847.5);
    expect(preview.nis?.employerMonthly).toBe(1_695);
    expect(preview.health?.weeksInPeriod).toBe(5);
    expect(preview.health?.periodAmount).toBe(41.25);
  });

  it("warns when fixed bank deductions exceed pay after statutory", () => {
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-over",
        employeeNumber: "E-999",
        displayName: "Over Allocated",
        dateOfBirth: "1990-01-15",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "BANK_TRANSFER",
      earnings: [
        {
          label: "Base salary",
          amount: 5_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
      ],
      bankAccounts: [
        {
          bankName: "Primary Bank",
          accountNumber: "1111",
          amount: null,
          isPrimary: true,
        },
        {
          bankName: "Secondary Bank",
          accountNumber: "2222",
          amount: 6_000,
          isPrimary: false,
        },
      ],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.netPay).toBeGreaterThanOrEqual(0);
    expect(
      preview.warnings.some((warning) =>
        warning.includes("Secondary bank fixed amounts"),
      ),
    ).toBe(true);
    expect(
      preview.bankDistribution?.find((line) => line.kind === "REMAINDER")
        ?.amount,
    ).toBe(preview.netPay);
  });

  it("still builds a partial payslip when statutory configs are missing", () => {
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-2",
        employeeNumber: "E-200",
        displayName: "Jordan Incomplete",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "CASH",
      earnings: [
        {
          label: "Base salary",
          amount: 10_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
      ],
      bankAccounts: [],
      readiness: {
        isReady: false,
        blockingIssues: ["NIS number missing."],
      },
      nisClasses: [],
      payeConfig: null,
      healthConfig: null,
    });

    expect(preview.grossPay).toBe(10_000);
    expect(preview.deductions).toEqual([]);
    expect(preview.netPay).toBe(10_000);
    expect(preview.warnings).toEqual(
      expect.arrayContaining([
        "NIS number missing.",
        expect.stringMatching(/^No NIS classes cover .+, so NIS can't be worked out\./),
        expect.stringMatching(/^No PAYE rates cover .+, so PAYE can't be worked out\./),
        expect.stringMatching(/^No Health Surcharge rates cover .+, so it can't be worked out\./),
      ]),
    );
  });

  it("refuses the payslip when no NIS classes cover the period and NIS is due", () => {
    const input = {
      employee: { id: "emp-9", employeeNumber: "E-900", displayName: "Rae Noschedule", dateOfBirth: "1990-01-01" },
      currency: "TTD",
      payFrequency: "MONTHLY" as const,
      paymentMethod: "CASH" as const,
      asOf: new Date("2027-01-31T12:00:00.000Z"),
      earnings: [{ label: "Base salary", amount: 5_000, frequency: "Monthly", isTaxable: true, source: "CONTRACT_SALARY" as const }],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: [],
      payeConfig: null,
      healthConfig: null,
    };
    const refused = assemblePayslipPreview(input);
    expect(refused.readiness.isReady).toBe(false);
    expect(refused.readiness.blockingIssues).toEqual([
      "No NIS classes cover 31 Jan 2027, so NIS can't be worked out. Add the NIB schedule in Settings → Statutory rates → NIS classes.",
      expect.stringMatching(/^No PAYE rates cover 31 Jan 2027/),
      expect.stringMatching(/^No Health Surcharge rates cover 31 Jan 2027/),
    ]);
    expect(refused.warnings).toContain(refused.readiness.blockingIssues[0]);
    const optedOut = assemblePayslipPreview({ ...input, exemptFromNis: true, exemptFromPaye: true, exemptFromHealthSurcharge: true });
    expect(optedOut.readiness.isReady).toBe(true);
    const byHand = assemblePayslipPreview({ ...input, exemptFromNis: true, statutoryOverrides: { payeAmount: 300, healthSurchargeAmount: 0 } });
    expect(byHand.readiness.isReady).toBe(true);
    expect(byHand.netPay).toBe(4_700);
  });

  it("keeps non-taxable allowances in gross pay but excludes them from taxable pay", () => {
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-3",
        employeeNumber: "E-300",
        displayName: "Sam Allowance",
        dateOfBirth: "1985-06-01",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "CHEQUE",
      asOf: new Date("2026-07-16T12:00:00.000Z"),
      earnings: [
        {
          label: "Base salary",
          amount: 28_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
        {
          label: "Travel",
          amount: 2_000,
          frequency: "Monthly",
          isTaxable: false,
          source: "CONTRACT_ALLOWANCE",
        },
      ],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.baseSalary).toBe(28_000);
    expect(preview.allowancesTotal).toBe(2_000);
    expect(preview.grossPay).toBe(30_000);
    expect(preview.monthlyTaxableEarnings).toBe(28_000);
    expect(preview.paye?.annualTaxableIncome).toBe(336_000);
    expect(preview.paye?.monthlyPaye).toBe(4_996.46);
  });

  it("includes taxable contract allowances in NIS/PAYE/Health taxable pay", () => {
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-3b",
        employeeNumber: "E-301",
        displayName: "Taxable Allowance",
        dateOfBirth: "1985-06-01",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "CHEQUE",
      asOf: new Date("2026-07-16T12:00:00.000Z"),
      earnings: [
        {
          label: "Base salary",
          amount: 28_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
        {
          label: "Housing",
          amount: 2_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_ALLOWANCE",
        },
      ],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.baseSalary).toBe(28_000);
    expect(preview.allowancesTotal).toBe(2_000);
    expect(preview.grossPay).toBe(30_000);
    expect(preview.monthlyTaxableEarnings).toBe(30_000);
    expect(preview.paye?.annualTaxableIncome).toBe(360_000);
    expect(preview.nis).not.toBeNull();
    expect(preview.health).not.toBeNull();
  });

  it("includes taxable variable earnings and variable deductions", () => {
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-4",
        employeeNumber: "E-400",
        displayName: "Taylor Variable",
        dateOfBirth: "1985-06-01",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "CHEQUE",
      asOf: new Date("2026-07-16T12:00:00.000Z"),
      earnings: [
        {
          label: "Base salary",
          amount: 10_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
        {
          label: "Overtime",
          amount: 1_500,
          frequency: "Monthly",
          isTaxable: true,
          source: "VARIABLE_EARNING",
          detail: "overtime",
        },
      ],
      deductions: [
        {
          label: "Correction deduction",
          amount: 250,
          detail: "manual adjustment",
        },
      ],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.grossPay).toBe(11_500);
    expect(preview.monthlyTaxableEarnings).toBe(11_500);
    expect(preview.earnings.map((line) => line.label)).toContain("Overtime");
    expect(preview.deductions.map((line) => line.label)).toContain(
      "Correction deduction",
    );
  });

  it("excludes unpaid-gap Mondays from NIS and Health when coverage ranges are set", () => {
    // October 2026: Mondays 5, 12, 19, 26. Hajaar-style gap drops 12 Oct → 3 weeks.
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-gap",
        employeeNumber: "E-GAP",
        displayName: "Gap Example",
        dateOfBirth: "1990-01-15",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "CASH",
      asOf: new Date("2026-10-15T12:00:00.000Z"),
      periodStart: new Date("2026-10-01T12:00:00.000Z"),
      periodEnd: new Date("2026-10-31T12:00:00.000Z"),
      contributionCoverageRanges: [
        { startDate: "2026-10-01", endDate: "2026-10-09" },
        { startDate: "2026-10-19", endDate: "2026-10-31" },
      ],
      earnings: [
        {
          label: "Base salary",
          amount: 30_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
      ],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.nis?.weeksInPeriod).toBe(3);
    expect(preview.nis?.employeeWeekly).toBe(169.5);
    expect(preview.nis?.employeeMonthly).toBe(508.5);
    expect(preview.nis?.employerMonthly).toBe(1_017);
    expect(preview.health?.weeksInPeriod).toBe(3);
    expect(preview.health?.weeklyAmount).toBe(8.25);
    expect(preview.health?.periodAmount).toBe(24.75);
    expect(
      preview.deductions.find((line) => line.label === "Health Surcharge")
        ?.detail,
    ).toBe("Standard 8.25/wk × 3");
    expect(preview.notes).toEqual(
      expect.arrayContaining([
        "Unpaid gap days excluded from NIS and Health contribution weeks.",
      ]),
    );
  });

  it("resolves NIS class per contract period from period earnings", () => {
    // Hajaar-style: ~1495 (Class II) × 1 week + ~2726 (Class IV) × 2 weeks.
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-seg-nis",
        employeeNumber: "E-SEG",
        displayName: "Segment NIS",
        dateOfBirth: "1990-01-15",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "CASH",
      asOf: new Date("2026-10-15T12:00:00.000Z"),
      periodStart: new Date("2026-10-01T12:00:00.000Z"),
      periodEnd: new Date("2026-10-31T12:00:00.000Z"),
      contributionCoverageRanges: [
        { startDate: "2026-10-01", endDate: "2026-10-09" },
        { startDate: "2026-10-19", endDate: "2026-10-31" },
      ],
      nisCoverageSegments: [
        {
          startDate: "2026-10-01",
          endDate: "2026-10-09",
          taxableEarnings: 1495.05,
        },
        {
          startDate: "2026-10-19",
          endDate: "2026-10-31",
          taxableEarnings: 2726.1,
        },
      ],
      earnings: [
        {
          label: "Base salary — period 1",
          amount: 1495.05,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
        {
          label: "Base salary — period 2",
          amount: 2726.1,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
      ],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.nisSegmentContributions).toHaveLength(2);
    expect(preview.nisSegmentContributions?.[0]?.contribution.classCode).toBe(
      "II",
    );
    expect(preview.nisSegmentContributions?.[0]?.weeksInPeriod).toBe(1);
    expect(preview.nisSegmentContributions?.[1]?.contribution.classCode).toBe(
      "IV",
    );
    expect(preview.nisSegmentContributions?.[1]?.weeksInPeriod).toBe(2);
    expect(preview.nis?.weeksInPeriod).toBe(3);
    expect(preview.nis?.employeeMonthly).toBe(21.3 + 37 * 2);
    expect(preview.nis?.employerMonthly).toBe(42.6 + 74 * 2);
    expect(preview.notes).toEqual(
      expect.arrayContaining([
        "NIS by contract period (mixed classes) — each period uses its own earnings class.",
      ]),
    );
    expect(
      preview.deductions.find((line) => line.label === "NIS (employee)")
        ?.detail,
    ).toBe("21.30×1 + 37.00×2");
  });

  it("keeps full-period Mondays when coverage ranges span the whole month", () => {
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-full-cover",
        employeeNumber: "E-FULL",
        displayName: "Full Cover",
        dateOfBirth: "1990-01-15",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "CASH",
      asOf: new Date("2026-07-16T12:00:00.000Z"),
      contributionCoverageRanges: [
        { startDate: "2026-07-01", endDate: "2026-07-31" },
      ],
      earnings: [
        {
          label: "Base salary",
          amount: 30_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
      ],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.nis?.weeksInPeriod).toBe(4);
    expect(preview.health?.weeksInPeriod).toBe(4);
    expect(preview.notes).not.toEqual(
      expect.arrayContaining([
        "Unpaid gap days excluded from NIS and Health contribution weeks.",
      ]),
    );
  });

  it("zeros NIS, PAYE, and Health when employee is opted out", () => {
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-exempt",
        employeeNumber: "E-EX",
        displayName: "Exempt Person",
        dateOfBirth: "1990-01-15",
        nisNumber: null,
        birNumber: null,
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "CASH",
      asOf: new Date("2026-07-16T12:00:00.000Z"),
      earnings: [
        {
          label: "Base salary",
          amount: 30_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
      ],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      exemptFromNis: true,
      exemptFromPaye: true,
      exemptFromHealthSurcharge: true,
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.nis?.category).toBe("EXEMPT");
    expect(preview.nis?.employeeMonthly).toBe(0);
    expect(preview.nis?.employerMonthly).toBe(0);
    expect(preview.paye).toBeNull();
    expect(preview.health?.exempt).toBe(true);
    expect(preview.health?.exemptionReason).toBe("EMPLOYEE_OPT_OUT");
    expect(preview.health?.periodAmount).toBe(0);
    expect(preview.employerContributions).toEqual([]);
    expect(preview.deductions.map((line) => line.label)).toEqual([]);
    expect(preview.netPay).toBe(30_000);
    expect(preview.notes).toEqual(
      expect.arrayContaining([
        expect.stringContaining("NIS exempt"),
        expect.stringContaining("PAYE exempt"),
        expect.stringContaining("employee opt out"),
      ]),
    );
  });
});

describe("payslipDeductionLabelForDisplay", () => {
  it("shows only the payee for manual (outside ACH) payments", () => {
    expect(
      payslipDeductionLabelForDisplay(
        "Manual payment — Guardian Life of the Caribbean",
      ),
    ).toBe("Guardian Life of the Caribbean");
  });

  it("shows a bank transfer as the bank name only", () => {
    expect(
      payslipDeductionLabelForDisplay(
        "Bank transfer — First Citizens Bank Limited",
      ),
    ).toBe("First Citizens Bank Limited");
    expect(payslipDeductionLabelForDisplay("PAYE")).toBe("PAYE");
  });

  it("keeps a plain statutory label", () => {
    expect(payslipDeductionLabelForDisplay("PAYE (income tax)")).toBe(
      "PAYE (income tax)",
    );
  });
});

describe("payslip employer name", () => {
  it("uses the organisation legal name when it is the TURHC registered name", () => {
    expect(
      payslipEmployerNameForDisplay({
        organizationName: "TURHC",
        legalName: TURHC_REGISTERED_NAME,
        shortName: "TURHC",
        organizationCode: "TURHC",
      }),
    ).toBe(TURHC_REGISTERED_NAME);
  });

  it("shows the registered name for TURHC when the slip only has the short name", () => {
    expect(
      payslipEmployerNameForDisplay({
        organizationName: "TURHC",
      }),
    ).toBe("Tobago Urban & Rural Housing Corporation Limited");
  });

  it("uses the ampersand registered name when the stored legal name says and", () => {
    expect(
      payslipEmployerNameForDisplay({
        organizationName: "TURHC",
        legalName: "Tobago Urban and Rural Housing Corporation Limited",
        shortName: "TURHC",
        organizationCode: "TURHC",
      }),
    ).toBe("Tobago Urban & Rural Housing Corporation Limited");
  });

  it("leaves another organisation name as stored", () => {
    expect(
      payslipEmployerNameForDisplay({
        organizationName: "Acme Ltd",
        legalName: "Acme Holdings Limited",
        shortName: "Acme",
      }),
    ).toBe("Acme Ltd");
  });
});

describe("payslip deduction groups and displayed net", () => {
  const deductions = [
    { label: "NIS (employee)", amount: 400 },
    { label: "PAYE (income tax)", amount: 900 },
    { label: "Health Surcharge", amount: 64.71 },
    {
      label: "Manual payment — Mt. Pleasant Credit Union",
      amount: 200,
      detail: "Paid outside ACH",
    },
    {
      label: "Bank transfer — First Citizens Bank Limited",
      amount: 3200,
      detail: "••••8552",
    },
  ];

  it("keeps a non-primary bank transfer in the voluntary group", () => {
    expect(payslipDeductionsForDisplay(deductions)).toEqual({
      statutory: [
        { label: "NIS (employee)", amount: 400 },
        { label: "PAYE (income tax)", amount: 900 },
        { label: "Health Surcharge", amount: 64.71 },
      ],
      voluntary: [
        {
          label: "Mt. Pleasant Credit Union",
          amount: 200,
          detail: "Paid outside ACH",
        },
        {
          label: "First Citizens Bank Limited",
          amount: 3200,
          detail: "••••8552",
        },
      ],
    });
  });

  it("includes the bank transfer in the deduction total and returns the stored net", () => {
    const remainder = 9235.29;
    const bankSplit = 3200;
    const statutoryAndVoluntary = 400 + 900 + 64.71 + 200;
    const grossPay = remainder + bankSplit + statutoryAndVoluntary;

    expect(payslipDisplayedDeductionTotal(deductions)).toBeCloseTo(
      statutoryAndVoluntary + bankSplit,
      2,
    );
    expect(payslipDisplayedNetPay({ grossPay, deductions })).toBeCloseTo(
      remainder,
      2,
    );
  });
});

describe("payslip net pay bank", () => {
  it("names the remainder bank and its stored mask, not a zero remainder", () => {
    expect(
      payslipNetPayBank([
        {
          bankName: "First Citizens Bank Limited",
          accountNumberMasked: "••••8552",
          amount: 3200,
          kind: "FIXED",
          accountType: null,
          settlementMethod: "ACH",
        },
        {
          bankName: "Republic Bank Limited",
          accountNumberMasked: "••••0331",
          amount: 9235.29,
          kind: "REMAINDER",
          accountType: null,
          settlementMethod: "ACH",
        },
      ]),
    ).toEqual({
      bankName: "Republic Bank Limited",
      accountNumberMasked: "••••0331",
    });
    expect(
      payslipNetPayBank([
        {
          bankName: "Republic Bank Limited",
          accountNumberMasked: "••••0331",
          amount: 0,
          kind: "REMAINDER",
          accountType: null,
          settlementMethod: "ACH",
        },
      ]),
    ).toBeNull();
    expect(payslipNetPayBank(null)).toBeNull();
  });
});

describe("payslip header facts", () => {
  it("formats a stored pay period and omits a missing payment date", () => {
    expect(
      payslipPayPeriodLabel({
        periodStart: "2026-12-01",
        periodEnd: "2026-12-31",
      }),
    ).toBe("01 Dec 2026 – 31 Dec 2026");
    expect(
      payslipPayPeriodLabel({
        asOf: "2026-12-31T12:00:00.000Z",
        payFrequency: "Monthly",
      }),
    ).toBe("01 Dec 2026 – 31 Dec 2026");
    expect(formatPayslipHeaderDate(null)).toBeNull();
    expect(formatPayslipHeaderDate("")).toBeNull();
  });

  it("starts the period on a hire or contract date inside the month and still runs to period end", () => {
    expect(
      payslipPayPeriodLabel({
        periodStart: "2026-12-01",
        periodEnd: "2026-12-31",
        coverageStarts: ["2026-12-07"],
      }),
    ).toBe("07 Dec 2026 – 31 Dec 2026");
    expect(
      payslipPayPeriodLabel({
        periodStart: "2026-12-01",
        periodEnd: "2026-12-31",
        coverageStarts: ["2026-11-01", "2026-12-01"],
      }),
    ).toBe("01 Dec 2026 – 31 Dec 2026");
    expect(
      payslipPayPeriodLabel({
        periodStart: "2026-12-01",
        periodEnd: "2026-12-31",
        coverageStarts: ["2026-12-15", "2026-12-07"],
      }),
    ).toBe("07 Dec 2026 – 31 Dec 2026");
  });

  it("reads a payslip number only when the snapshot already has one", () => {
    expect(
      payslipReferenceFromSnapshot({
        version: 2,
        payslip: { payslipNumber: " PS-22 " },
        meta: { organizationName: "TURHC" },
      }),
    ).toBe("PS-22");
    expect(
      payslipReferenceFromSnapshot({
        version: 2,
        payslip: { employee: { employeeNumber: "22" } },
        meta: { organizationName: "TURHC" },
      }),
    ).toBeNull();
  });

  it("compacts a same-year paid range and reads an account ending from the mask", () => {
    expect(
      payslipPaidDaysLabel({
        periodStart: "2026-12-01",
        periodEnd: "2026-12-31",
        coverageStarts: ["2026-12-07"],
      }),
    ).toBe("07 Dec – 31 Dec 2026");
    expect(payslipAccountEndingLabel("••••0331")).toBe("Account ending 0331");
    expect(payslipAccountEndingLabel("")).toBeNull();
    expect(payslipAccountEndingLabel("••")).toBeNull();
    expect(payslipRemainderAccountMask("••••9431")).toBe("....9431");
    expect(payslipRemainderAccountMask("Account ending 8552")).toBe("....8552");
    expect(payslipRemainderAccountMask("••")).toBeNull();
  });

  it("shows a stored PAYE disclosure and omits the line when the snapshot has none", () => {
    expect(
      payslipLineSecondaryForDisplay({
        label: "PAYE (income tax)",
        amount: 2100,
        disclosure: "Annual TD1 deductions: TTD 90,000.00",
      }),
    ).toBe("Annual TD1 deductions: TTD 90,000.00");
    expect(
      payslipLineSecondaryForDisplay(
        {
          label: "PAYE (income tax)",
          amount: 2100,
          disclosure: "Annual TD1 deductions: TTD 90,000.00",
        },
        { showAnnualTd1: false },
      ),
    ).toBeNull();
    expect(
      payslipLineSecondaryForDisplay({
        label: "PAYE (income tax)",
        amount: 2100,
        detail: "Annual tax 12000.00",
      }),
    ).toBeNull();
    expect(
      payslipLineSecondaryForDisplay({
        label: "NIS (employee)",
        amount: 400,
        detail: "Class XVI",
      }),
    ).toBe("Class XVI");
  });
});

describe("allowance treatment on a payslip", () => {
  it("pays the approved travelling allowance without adding it to PAYE", () => {
    const asOf = "2026-07-31";
    const taxable = {
      classification: "TAXABLE" as const,
      payeApplicable: true,
      nisApplicable: true,
      healthApplicable: true,
      earningKind: "EMOLUMENT" as const,
      approvedExemptLimit: null,
      approvalReference: null,
      approvalEffectiveOn: null,
      approvalExpiresOn: null,
      exemptionRequiresApproval: false,
      subjectToTravellingDispensationCeiling: false,
      asOf,
      td4Category: "OTHER_ALLOWANCE" as const,
    };
    const preview = assemblePayslipPreview({
      employee: {
        id: "emp-1",
        employeeNumber: "E-100",
        displayName: "Alex Example",
        dateOfBirth: "1990-01-15",
      },
      currency: "TTD",
      payFrequency: "MONTHLY",
      paymentMethod: "BANK_TRANSFER",
      asOf: new Date("2026-07-16T12:00:00.000Z"),
      earnings: [
        {
          label: "Base salary — Engineer",
          amount: 16_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_SALARY",
        },
        {
          label: "Housing allowance",
          amount: 2_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_ALLOWANCE",
          treatment: taxable,
        },
        {
          label: "Transport allowance",
          amount: 1_000,
          frequency: "Monthly",
          isTaxable: true,
          source: "CONTRACT_ALLOWANCE",
          treatment: taxable,
        },
        {
          label: "Travelling allowance",
          amount: 2_500,
          frequency: "Monthly",
          isTaxable: false,
          source: "CONTRACT_ALLOWANCE",
          treatment: {
            ...taxable,
            classification: "NON_TAXABLE",
            payeApplicable: false,
            healthApplicable: false,
            approvedExemptLimit: 2_500,
            approvalReference: "BIR-TRAVEL-2026",
            approvalEffectiveOn: "2026-01-01",
            exemptionRequiresApproval: true,
            td4Category: "TRAVEL_ALLOWANCE",
          },
        },
      ],
      bankAccounts: [],
      readiness: { isReady: true, blockingIssues: [] },
      nisClasses: TT_NIS_2026_CLASSES,
      payeConfig: TT_PAYE_2026_CONFIG,
      healthConfig: TT_HEALTH_SURCHARGE_2026,
    });

    expect(preview.grossPay).toBe(21_500);
    expect(preview.monthlyTaxableEarnings).toBe(19_000);
    expect(preview.monthlyNonTaxableEarnings).toBe(2_500);
    expect(preview.monthlyNisAssessableEarnings).toBe(21_500);
    expect(preview.paye?.annualTaxableIncome).toBe(228_000);
    expect(preview.earnings.find((line) => line.label === "Travelling allowance")?.approvedExempt).toBe(2_500);
  });
});
