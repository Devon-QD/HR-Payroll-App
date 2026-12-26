import { describe, expect, it } from "vitest";

import { parseTd4Mapping, td4FieldResolver } from "@/src/modules/payroll/lib/td4-mapping";
import {
  addTd4OpeningBalance,
  blocksTd4,
  buildTd4EtaxFile,
  buildTd4MergeFile,
  checkTd4Records,
  isValidBirNumber,
  isValidNisNumber,
  isValidPayeNumber,
  normaliseBirNumber,
  normaliseNisNumber,
  healthWeeksFromAmount,
  sumTd4Payslips,
  TD4_FIELDS,
  td4SlipBreakdown,
  td4NeedsPaidBeforeAnswer,
  td4PaidFromDate,
  td4MergeFieldName,
  td4Text,
  weeksEmployedInYear,
  type Td4PayslipInput,
  type Td4Record,
} from "@/src/modules/payroll/lib/td4";

const record: Td4Record = {
  employeeId: "e1",
  employeeNumber: "21",
  incomeYear: 2026,
  employerBirNumber: "0009999990",
  employerPayeNumber: "PYE-12345678",
  employeeBirNumber: "0123456789",
  employeeName: "Jane Doe",
  employeeAddress: "12 Main Road Arima",
  employeeNisNumber: "101234567",
  totalDeductions: null,
  weeksEmployed: 52,
  remuneration: 120000,
  commission: null,
  allowanceIt76: null,
  travelAllowance: 6000,
  otherAllowance: 1200.5,
  previousIncome: null,
  savingsPlan: null,
  grossEarnings: 127200.5,
  employerContributions: null,
  travelDispensation: null,
  employeeContributions: null,
  nisDeducted: 5408.4,
  incomeTax: 14000,
  healthSurchargeWeeks: 52,
  healthSurchargeWeeksHigher: 52,
  healthSurchargeWeeksLower: 0,
  healthSurchargeAmount: 429,
  td4Type: "Income",
};

describe("TD4 e-Tax file", () => {
  it("has 27 fields per line, no header, no quotes, CRLF line ends", () => {
    const file = buildTd4EtaxFile([record, { ...record, employeeId: "e2", employeeName: "John, Smith" }]);
    const lines = file.split("\r\n").filter(Boolean);
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line.split(",")).toHaveLength(27);
    expect(file).not.toContain('"');
    expect(lines[0].startsWith("2026,0009999990,PYE-12345678,0123456789,Jane Doe,")).toBe(true);
    expect(lines[0].endsWith(",52,52,0,429.00,Income")).toBe(true);
    expect(lines[1]).toContain(",John Smith,");
    expect(TD4_FIELDS).toHaveLength(27);
  });

  it("writes amounts to the cent, or to whole dollars when asked, and blanks for unused amounts", () => {
    const cents = buildTd4EtaxFile([record]).trim().split(",");
    expect(cents[16]).toBe("127200.50");
    expect(cents[7]).toBe("");
    const dollars = buildTd4EtaxFile([record], "dollars").trim().split(",");
    expect(dollars[16]).toBe("127201");
  });

  it("gives a mail-merge file with merge-field names without spaces", () => {
    const [header] = buildTd4MergeFile([record]).split("\r\n");
    expect(header.split(",")).toHaveLength(27);
    expect(header).not.toMatch(/\s/);
    expect(td4MergeFieldName("Health Surcharge Weeks @ $8.25")).toBe("HealthSurchargeWeeksAt825");
    expect(td4MergeFieldName("Allowance (IT 76)")).toBe("AllowanceIT76");
  });
});

describe("TD4 identifiers", () => {
  it("pads BIR numbers and rejects repeated digits", () => {
    expect(normaliseBirNumber("9999990")).toBe("0009999990");
    expect(isValidBirNumber("0009999990")).toBe(true);
    expect(isValidBirNumber("1111111111")).toBe(false);
    expect(isValidBirNumber("123")).toBe(false);
  });
  it("checks PAYE and NIS numbers", () => {
    expect(isValidPayeNumber("PYE-12345678")).toBe(true);
    expect(isValidPayeNumber("PYE-1234")).toBe(false);
    expect(isValidNisNumber("101234567")).toBe(true);
    expect(isValidNisNumber("103234567")).toBe(false);
    expect(isValidNisNumber("12345678")).toBe(false);
    expect(normaliseNisNumber("1234567 8")).toBe("012345678");
    expect(normaliseNisNumber("101234567")).toBe("101234567");
  });
  it("cleans text for the file", () => {
    expect(td4Text('12, "Main"\nRoad')).toBe("12 Main Road");
  });
  it("lists what e-Tax would reject", () => {
    const issues = checkTd4Records({
      employerBirNumber: "",
      employerPayeNumber: "PYE-12345678",
      records: [{ ...record, employeeBirNumber: "", employeeAddress: "", weeksEmployed: 0 }],
    });
    expect(issues.map((issue) => issue.message).join(" ")).toMatch(/Employer BIR/);
    expect(issues.filter((issue) => issue.employeeId === "e1" && blocksTd4(issue))).toHaveLength(3);
  });
});

describe("TD4 Health Surcharge set by hand", () => {
  const slip = (healthDeducted: number | undefined, health: Td4PayslipInput["health"] = { tier: "HIGHER", weeksInPeriod: 4, periodAmount: 33 }): Td4PayslipInput => ({
    grossPay: 5000, allowancesTotal: 0, paye: 0, nisEmployee: 0, earnings: [], health, healthDeducted,
  });
  const health = (...slips: Td4PayslipInput[]) => {
    const totals = sumTd4Payslips(slips);
    return [totals.healthCents, totals.healthWeeksHigher, totals.healthWeeksLower, totals.healthWeeksToCheck];
  };
  it("reports what was taken from the pay, with weeks to match", () => {
    expect(health(slip(33))).toEqual([3300, 4, 0, 0]);
    expect(health(slip(undefined))).toEqual([3300, 4, 0, 0]);
    expect(health(slip(16.5))).toEqual([1650, 2, 0, 0]);
    expect(health(slip(19.2))).toEqual([1920, 0, 4, 0]);
    expect(health(slip(0))).toEqual([0, 0, 0, 0]);
    expect(health(slip(33, null))).toEqual([3300, 4, 0, 0]);
  });
  it("keeps the amount and asks for the weeks to be checked when they don't divide", () => {
    expect(health(slip(33), slip(10))).toEqual([4300, 4, 0, 1]);
  });
});

describe("TD4 sums", () => {
  it("leaves expense reimbursements out and splits travel and other allowances", () => {
    const totals = sumTd4Payslips([
      {
        grossPay: 10700,
        allowancesTotal: 700,
        paye: 1000,
        nisEmployee: 450.7,
        earnings: [
          { label: "Base salary", amount: 10000 },
          { label: "Travelling allowance", amount: 500 },
          { label: "Phone allowance", amount: 200 },
        ],
        health: { tier: "HIGHER", weeksInPeriod: 4, periodAmount: 33 },
      },
      {
        grossPay: 10850,
        allowancesTotal: 700,
        paye: 1000,
        nisEmployee: 450.7,
        earnings: [
          { label: "Base salary", amount: 10000 },
          { label: "Travelling allowance", amount: 500 },
          { label: "Phone allowance", amount: 200 },
          { label: "Expense reimbursement EXP-00001", amount: 150 },
        ],
        health: { tier: "LOWER", weeksInPeriod: 5, periodAmount: 24 },
      },
    ]);
    expect(totals.grossEarningsCents).toBe(2140000);
    expect(totals.travelCents).toBe(100000);
    expect(totals.otherAllowanceCents).toBe(40000);
    expect(totals.remunerationCents).toBe(2000000);
    expect(totals.healthWeeksHigher).toBe(4);
    expect(totals.healthWeeksLower).toBe(5);
    expect(totals.healthCents).toBe(5700);
    expect(totals.travelDispensationCents).toBe(0);
  });

  it("reports a travelling dispensation only from an approved exempt travel line", () => {
    const totals = sumTd4Payslips(
      [
        {
          grossPay: 21500,
          allowancesTotal: 5500,
          paye: 2875,
          nisEmployee: 0,
          earnings: [
            { label: "Base salary", amount: 16000 },
            { label: "Housing allowance", amount: 2000 },
            { label: "Travelling allowance", amount: 2500, approvedExempt: 1500 },
            { label: "Phone allowance", amount: 1000, approvedExempt: 1000 },
          ],
          health: null,
        },
      ],
      (label) => {
        if (label.startsWith("Base")) return "remuneration";
        if (label.startsWith("Housing")) return "otherAllowance";
        if (label.startsWith("Travelling")) return "travelAllowance";
        return "otherAllowance";
      },
    );
    expect(totals.travelCents).toBe(250000);
    expect(totals.travelDispensationCents).toBe(150000);
    expect(totals.otherAllowanceCents).toBe(300000);
  });

  it("counts weeks employed as Mondays while employed, at most 52", () => {
    expect(weeksEmployedInYear(2026, new Date("2020-01-01"), null)).toBe(52);
    expect(weeksEmployedInYear(2026, new Date("2026-11-30"), null)).toBe(5);
    expect(weeksEmployedInYear(2026, new Date("2020-01-01"), new Date("2026-01-11"))).toBe(1);
    expect(weeksEmployedInYear(2026, new Date("2027-01-04"), null)).toBe(0);
  });
});

const slips = [
  {
    grossPay: 10700,
    allowancesTotal: 700,
    paye: 1000,
    nisEmployee: 450.7,
    earnings: [
      { label: "Base salary — Manager", amount: 10000 },
      { label: "Travelling Allowance", amount: 500 },
      { label: "Phone Allowance", amount: 200 },
    ],
    health: { tier: "HIGHER" as const, weeksInPeriod: 4, periodAmount: 33 },
  },
  {
    grossPay: 11850,
    allowancesTotal: 700,
    paye: 1100,
    nisEmployee: 450.7,
    earnings: [
      { label: "Base salary — Manager", amount: 10000 },
      { label: "Travelling Allowance", amount: 500 },
      { label: "Phone Allowance", amount: 200 },
      { label: "Bonus", amount: 1000 },
      { label: "Expense reimbursement EXP-00002", amount: 150 },
    ],
    health: { tier: "HIGHER" as const, weeksInPeriod: 5, periodAmount: 41.25 },
  },
];

describe("TD4 sums by pay item", () => {
  it("gives the same figures as before when nothing is confirmed", () => {
    const before = sumTd4Payslips(slips);
    const after = sumTd4Payslips(slips, td4FieldResolver(parseTd4Mapping(null), ["Travelling Allowance", "Phone Allowance"]));
    expect(after).toEqual({ ...before, commissionCents: 0, allowanceIt76Cents: 0, previousIncomeCents: 0 });
    expect(after.remunerationCents).toBe(2100000);
    expect(after.travelCents).toBe(100000);
    expect(after.otherAllowanceCents).toBe(40000);
    expect(after.grossEarningsCents).toBe(2240000);
  });

  it("follows the saved field for each pay item; gross is the reported fields only", () => {
    const mapping = parseTd4Mapping({ items: { Bonus: "previousIncome", "Phone Allowance": "notReported", "Base salary": "commission" } });
    const totals = sumTd4Payslips(slips, td4FieldResolver(mapping, ["Travelling Allowance", "Phone Allowance"]));
    expect(totals.previousIncomeCents).toBe(100000);
    expect(totals.otherAllowanceCents).toBe(0);
    expect(totals.remunerationCents).toBe(2000000); // base salary can't be moved
    expect(totals.commissionCents).toBe(0);
    expect(totals.grossEarningsCents).toBe(2000000 + 100000 + 100000);
  });
});

describe("TD4 partial years", () => {
  const hired = new Date("2026-03-02");
  const firstSlip = new Date("2026-09-01");

  it("asks only when the hire date is before the first EdgeConnect payslip", () => {
    expect(td4NeedsPaidBeforeAnswer({ year: 2026, hireDate: hired, firstPayslipPeriodStart: firstSlip })).toBe(true);
    expect(td4NeedsPaidBeforeAnswer({ year: 2026, hireDate: new Date("2026-09-14"), firstPayslipPeriodStart: firstSlip })).toBe(false);
    expect(td4NeedsPaidBeforeAnswer({ year: 2026, hireDate: new Date("2018-05-01"), firstPayslipPeriodStart: new Date("2026-01-01") })).toBe(false);
  });

  it("counts weeks from the first payslip for people new to us, from the hire date when we paid them before", () => {
    const newToUs = td4PaidFromDate({ year: 2026, hireDate: hired, firstPayslipPeriodStart: firstSlip, paidBeforeEdgeConnect: false });
    expect(newToUs.toISOString().slice(0, 10)).toBe("2026-09-01");
    expect(weeksEmployedInYear(2026, newToUs, null)).toBe(17);
    const paidBefore = td4PaidFromDate({ year: 2026, hireDate: hired, firstPayslipPeriodStart: firstSlip, paidBeforeEdgeConnect: true });
    expect(paidBefore.toISOString().slice(0, 10)).toBe("2026-03-02");
    expect(weeksEmployedInYear(2026, paidBefore, null)).toBe(44);
    const midMonth = td4PaidFromDate({ year: 2026, hireDate: new Date("2026-09-14"), firstPayslipPeriodStart: firstSlip, paidBeforeEdgeConnect: false });
    expect(midMonth.toISOString().slice(0, 10)).toBe("2026-09-14");
    const longServing = td4PaidFromDate({ year: 2026, hireDate: new Date("2015-01-05"), firstPayslipPeriodStart: new Date("2026-08-01"), paidBeforeEdgeConnect: true });
    expect(longServing.toISOString().slice(0, 10)).toBe("2026-01-01");
  });

  it("adds a verified opening balance and works out its Health Surcharge weeks", () => {
    const totals = sumTd4Payslips(slips, td4FieldResolver(parseTd4Mapping(null), ["Travelling Allowance", "Phone Allowance"]));
    expect(addTd4OpeningBalance(totals, { grossPayCents: 7000000, payeCents: 700000, nisCents: 300000, healthCents: 825 * 30 })).toBe(true);
    expect(totals.remunerationCents).toBe(2100000 + 7000000);
    expect(totals.grossEarningsCents).toBe(2240000 + 7000000);
    expect(totals.payeCents).toBe(210000 + 700000);
    expect(totals.healthWeeksHigher).toBe(9 + 30);
    expect(healthWeeksFromAmount(480 * 7)).toEqual({ higher: 0, lower: 7 });
    expect(healthWeeksFromAmount(1001)).toBeNull();
    // Given back on a correction.
    expect(healthWeeksFromAmount(-825 * 2)).toEqual({ higher: -2, lower: 0 });
  });

  it("flags more Health Surcharge weeks than weeks employed as a warning, not a blocker", () => {
    const issues = checkTd4Records({
      employerBirNumber: record.employerBirNumber,
      employerPayeNumber: record.employerPayeNumber,
      records: [{ ...record, weeksEmployed: 17, healthSurchargeWeeks: 22 }],
    });
    const health = issues.find((issue) => /Health Surcharge is for 22 weeks/.test(issue.message));
    expect(health?.kind).toBe("warning");
    expect(blocksTd4(health!)).toBe(false);
    expect(blocksTd4({ employeeId: null, employeeName: "x", message: "y" })).toBe(true);
    expect(blocksTd4({ employeeId: null, employeeName: "x", message: "y", kind: "question" })).toBe(true);
  });
});

describe("TD4 per-payslip breakdown", () => {
  it("adds up to the same totals as the annual sum, and lists what was left out", () => {
    const fieldFor = td4FieldResolver(parseTd4Mapping({ items: { Bonus: "previousIncome" } }), ["Travelling Allowance", "Phone Allowance"]);
    const totals = sumTd4Payslips(slips, fieldFor);
    const parts = slips.map((slip) => td4SlipBreakdown(slip, fieldFor));
    const add = (pick: (part: (typeof parts)[number]) => number) => parts.reduce((sum, part) => sum + pick(part), 0);
    expect(add((part) => part.grossCents)).toBe(totals.grossEarningsCents);
    expect(add((part) => part.fieldCents.remuneration)).toBe(totals.remunerationCents);
    expect(add((part) => part.fieldCents.previousIncome)).toBe(100000);
    expect(add((part) => part.payeCents)).toBe(totals.payeCents);
    expect(add((part) => part.healthWeeksHigher)).toBe(totals.healthWeeksHigher);
    expect(parts[1].notReportedCents).toBe(15000);
    expect(parts[1].lines.find((line) => line.label.startsWith("Expense"))?.field).toBe("notReported");
  });
});
