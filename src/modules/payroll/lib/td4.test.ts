import { describe, expect, it } from "vitest";

import {
  buildTd4EtaxFile,
  buildTd4MergeFile,
  checkTd4Records,
  isValidBirNumber,
  isValidNisNumber,
  isValidPayeNumber,
  normaliseBirNumber,
  normaliseNisNumber,
  sumTd4Payslips,
  TD4_FIELDS,
  td4MergeFieldName,
  td4Text,
  weeksEmployedInYear,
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
    expect(issues.filter((issue) => issue.employeeId === "e1")).toHaveLength(3);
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
  });

  it("counts weeks employed as Mondays while employed, at most 52", () => {
    expect(weeksEmployedInYear(2026, new Date("2020-01-01"), null)).toBe(52);
    expect(weeksEmployedInYear(2026, new Date("2026-11-30"), null)).toBe(5);
    expect(weeksEmployedInYear(2026, new Date("2020-01-01"), new Date("2026-01-11"))).toBe(1);
    expect(weeksEmployedInYear(2026, new Date("2027-01-04"), null)).toBe(0);
  });
});
