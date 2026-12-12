import { describe, expect, it } from "vitest";

import {
  annualiseMonthly,
  classifyAllowancePeriod,
  IRD_TRAVELLING_DISPENSATION_MONTHLY_CEILING,
  resolveContractAllowanceTreatment,
  summariseCashEarnings,
  type AllowancePeriodInput,
  type StoredAllowanceCategoryTreatment,
} from "@/src/modules/payroll/lib/allowance-classification";
import { computePayeContribution } from "@/src/modules/payroll/lib/paye-contribution";
import { TT_PAYE_2026_CONFIG } from "@/src/modules/payroll/lib/statutory-test-values.fixture";

const AS_OF = "2026-07-31";

function allowance(
  overrides: Partial<AllowancePeriodInput> & Pick<AllowancePeriodInput, "amount" | "classification">,
): AllowancePeriodInput {
  return {
    payeApplicable: true,
    nisApplicable: true,
    healthApplicable: true,
    earningKind: "EMOLUMENT",
    approvedExemptLimit: null,
    approvalReference: null,
    approvalEffectiveOn: null,
    approvalExpiresOn: null,
    exemptionRequiresApproval: false,
    subjectToTravellingDispensationCeiling: false,
    asOf: AS_OF,
    td4Category: "OTHER_ALLOWANCE",
    ...overrides,
  };
}

function approvedTravel(amount: number, limit: number | null): AllowancePeriodInput {
  return allowance({
    amount,
    classification: "NON_TAXABLE",
    approvedExemptLimit: limit,
    approvalReference: "BIR-TRAVEL-2026",
    approvalEffectiveOn: "2026-01-01",
    exemptionRequiresApproval: true,
    td4Category: "TRAVEL_ALLOWANCE",
    nisApplicable: false,
    healthApplicable: false,
  });
}

describe("allowance classification", () => {
  it("keeps an approved non-taxable allowance out of PAYE and in gross cash", () => {
    const lines = [
      { kind: "BASIC" as const, split: classifyAllowancePeriod(allowance({ amount: 16_000, classification: "TAXABLE", td4Category: "REMUNERATION" })) },
      { kind: "ALLOWANCE" as const, split: classifyAllowancePeriod(allowance({ amount: 2_000, classification: "TAXABLE" })) },
      { kind: "ALLOWANCE" as const, split: classifyAllowancePeriod(allowance({ amount: 1_000, classification: "TAXABLE" })) },
      { kind: "ALLOWANCE" as const, split: classifyAllowancePeriod(approvedTravel(2_500, 2_500)) },
    ];
    const statement = summariseCashEarnings(lines);

    expect(statement.grossCash).toBe(21_500);
    expect(statement.payeEmoluments).toBe(19_000);
    expect(statement.nonTaxableAllowances).toBe(2_500);
    expect(statement.travelDispensation).toBe(2_500);
    expect(annualiseMonthly(statement.payeEmoluments)).toBe(228_000);
    expect(annualiseMonthly(statement.nonTaxableAllowances)).toBe(30_000);
    expect(annualiseMonthly(statement.grossCash)).toBe(258_000);

    const paye = computePayeContribution({
      monthlyTaxableEarnings: statement.payeEmoluments,
      config: TT_PAYE_2026_CONFIG,
    });
    expect(paye.annualTaxableIncome).toBe(228_000);
    expect(paye.personalAllowance).toBe(90_000);
    expect(paye.chargeableIncome).toBe(138_000);
    expect(paye.annualTax).toBe(34_500);
    expect(paye.monthlyPaye).toBe(2_875);
  });

  it("does not treat a travelling allowance as exempt because of its name", () => {
    const split = classifyAllowancePeriod(
      allowance({
        amount: 2_500,
        classification: "TAXABLE",
        td4Category: "TRAVEL_ALLOWANCE",
      }),
    );
    expect(split.payeTaxable).toBe(2_500);
    expect(split.nonTaxable).toBe(0);
    expect(split.travelDispensation).toBe(0);
  });

  it("caps a travelling dispensation at the Inland Revenue monthly ceiling", () => {
    const split = classifyAllowancePeriod({
      ...approvedTravel(2_500, 2_500),
      subjectToTravellingDispensationCeiling: true,
    });
    expect(IRD_TRAVELLING_DISPENSATION_MONTHLY_CEILING).toBe(1_500);
    expect(split.approvedExempt).toBe(1_500);
    expect(split.payeTaxable).toBe(1_000);
    expect(split.travelDispensation).toBe(1_500);
    expect(split.warnings.some((warning) => warning.includes("1500.00"))).toBe(true);
  });

  it("taxes the full amount when the dispensation has expired or is missing", () => {
    const expired = classifyAllowancePeriod({
      ...approvedTravel(2_500, 2_500),
      approvalExpiresOn: "2026-06-30",
    });
    expect(expired.payeTaxable).toBe(2_500);
    expect(expired.nonTaxable).toBe(0);
    expect(expired.warnings.some((warning) => warning.includes("expired"))).toBe(true);

    const missing = classifyAllowancePeriod({
      ...approvedTravel(2_500, 2_500),
      approvalReference: null,
    });
    expect(missing.payeTaxable).toBe(2_500);
    expect(missing.warnings.some((warning) => warning.includes("Missing BIR"))).toBe(true);
  });

  it("taxes only the excess of a partially exempt allowance", () => {
    const split = classifyAllowancePeriod(
      allowance({
        amount: 2_000,
        classification: "PARTIALLY_TAXABLE",
        approvedExemptLimit: 800,
        approvalReference: "BIR-MEAL-1",
        approvalEffectiveOn: "2026-01-01",
        exemptionRequiresApproval: true,
      }),
    );
    expect(split.nonTaxable).toBe(800);
    expect(split.payeTaxable).toBe(1_200);
    expect(split.travelDispensation).toBe(0);
  });

  it("keeps NIS assessable earnings independent of the PAYE exemption", () => {
    const split = classifyAllowancePeriod({
      ...approvedTravel(2_500, 2_500),
      nisApplicable: true,
      healthApplicable: false,
    });
    expect(split.payeTaxable).toBe(0);
    expect(split.nisAssessable).toBe(2_500);
    expect(split.healthEarnings).toBe(0);
  });

  it("keeps a reimbursement out of emoluments and off the TD4", () => {
    const split = classifyAllowancePeriod(
      allowance({
        amount: 400,
        classification: "TAXABLE",
        earningKind: "REIMBURSEMENT",
        td4Category: "OTHER_ALLOWANCE",
      }),
    );
    expect(split.reimbursement).toBe(400);
    expect(split.payeTaxable).toBe(0);
    expect(split.nisAssessable).toBe(0);
    expect(split.td4Category).toBe("notReported");
    const statement = summariseCashEarnings([{ kind: "OTHER", split }]);
    expect(statement.grossCash).toBe(0);
    expect(statement.reimbursements).toBe(400);
  });

  it("keeps a legacy contract checkbox when the category is still a simple yes or no", () => {
    const category: StoredAllowanceCategoryTreatment = {
      isTaxableDefault: false,
      taxClassification: "NON_TAXABLE",
      payeApplicable: false,
      nisApplicable: false,
      healthApplicable: false,
      approvedExemptLimitMonthly: null,
      approvalReference: null,
      effectiveFrom: null,
      effectiveTo: null,
      exemptionRequiresApproval: false,
      subjectToTravellingDispensationCeiling: false,
      td4Category: "OTHER_ALLOWANCE",
    };
    const treatment = resolveContractAllowanceTreatment({
      contractIsTaxable: true,
      asOf: AS_OF,
      category,
    });
    expect(treatment.classification).toBe("TAXABLE");
    expect(treatment.payeApplicable).toBe(true);
    expect(treatment.nisApplicable).toBe(true);
  });

  it("uses the category dispensation when the contract checkbox alone would exempt the excess", () => {
    const category: StoredAllowanceCategoryTreatment = {
      isTaxableDefault: false,
      taxClassification: "PARTIALLY_TAXABLE",
      payeApplicable: true,
      nisApplicable: true,
      healthApplicable: true,
      approvedExemptLimitMonthly: 1_500,
      approvalReference: "BIR-1",
      effectiveFrom: "2026-01-01",
      effectiveTo: null,
      exemptionRequiresApproval: true,
      subjectToTravellingDispensationCeiling: true,
      td4Category: "TRAVEL_ALLOWANCE",
    };
    const treatment = resolveContractAllowanceTreatment({
      contractIsTaxable: false,
      asOf: AS_OF,
      category,
    });
    const split = classifyAllowancePeriod({ ...treatment, amount: 2_500 });
    expect(split.approvedExempt).toBe(1_500);
    expect(split.payeTaxable).toBe(1_000);
  });
});
