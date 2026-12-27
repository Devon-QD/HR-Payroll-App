import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  corporatePalette,
  whiteTextContrast,
  wrappedLineCount,
  type CorporateReportBranding,
} from "@/src/lib/xlsx-corporate-report";
import type {
  PayRunPaysheetRow,
  PayRunPaysheetWorkbookData,
} from "@/src/modules/payroll/data/get-pay-run-paysheet";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { prepareReportLogo } from "@/src/modules/reports/lib/prepare-report-logo";

import { buildPayRunPaysheetXlsx } from "./paysheet-xlsx-export";

const MONEY_KEYS = [
  "baseSalary",
  "allowancesTotal",
  "grossPay",
  "paye",
  "nisEmployee",
  "healthSurcharge",
  "otherDeductions",
  "totalDeductions",
  "netPay",
] as const;

function row(index: number, over: Partial<PayRunPaysheetRow> = {}): PayRunPaysheetRow {
  const baseSalary = roundToCents(6000 + index * 137.35);
  const allowancesTotal = index % 3 === 0 ? 1250.5 : 0;
  const grossPay = roundToCents(baseSalary + allowancesTotal);
  const paye = roundToCents(index % 4 === 0 ? 0 : grossPay * 0.11);
  const nisEmployee = 231.4;
  const healthSurcharge = 33;
  const otherDeductions = index % 5 === 0 ? -75.25 : 0;
  const totalDeductions = roundToCents(
    paye + nisEmployee + healthSurcharge + otherDeductions,
  );
  return {
    employeeNumber: String(index + 1).padStart(4, "0"),
    employeeName: `Employee Number ${index + 1}`,
    departmentName: "Corporate Services",
    jobTitle: "Administrative Officer",
    coverageNote: null,
    baseSalary,
    allowancesTotal,
    grossPay,
    paye,
    nisEmployee,
    healthSurcharge,
    otherDeductions,
    totalDeductions,
    netPay: roundToCents(grossPay - totalDeductions),
    nisEmployer: 462.8,
    nisPayment: 694.2,
    status: "POSTED",
    isExcluded: false,
    exclusionReason: null,
    ...over,
  };
}

function registerData(
  rows: PayRunPaysheetRow[],
  over: Partial<PayRunPaysheetWorkbookData> = {},
): PayRunPaysheetWorkbookData {
  const sum = (key: keyof PayRunPaysheetWorkbookData["totals"]) =>
    rows.reduce((total, item) => roundToCents(total + item[key]), 0);
  return {
    organizationId: "org-1",
    payRunId: "run-1",
    runNumber: "PAY-000050",
    status: "POSTED",
    statusLabel: "Closed",
    runKind: "REGULAR",
    currency: "TTD",
    organizationName: "Acme & Sons Ltd",
    periodName: "December 2026",
    periodKey: "2026-12",
    periodStart: "2026-12-01",
    periodEnd: "2026-12-31",
    isPreview: false,
    includedCount: rows.length,
    excludedCount: 0,
    rows,
    excludedRows: [],
    totals: {
      baseSalary: sum("baseSalary"),
      allowancesTotal: sum("allowancesTotal"),
      grossPay: sum("grossPay"),
      paye: sum("paye"),
      nisEmployee: sum("nisEmployee"),
      healthSurcharge: sum("healthSurcharge"),
      otherDeductions: sum("otherDeductions"),
      totalDeductions: sum("totalDeductions"),
      netPay: sum("netPay"),
      nisEmployer: sum("nisEmployer"),
      nisPayment: sum("nisPayment"),
    },
    nisRows: rows.map((item) => ({
      employeeNumber: item.employeeNumber,
      employeeName: item.employeeName,
      classLabel: "XI",
      weeksInPeriod: 4,
      employeeWeekly: 57.85,
      employerWeekly: 115.7,
      periodLabel: null,
      jobTitle: null,
      activeWeekSlots: null,
    })),
    bankRows: rows.map((item) => ({
      employeeNumber: item.employeeNumber,
      employeeName: item.employeeName,
      bankName: "Republic Bank",
      accountNumber: "****1234",
      accountType: "SAVINGS",
      splitType: "Remainder",
      amount: item.netPay,
    })),
    ...over,
  };
}

const plain: CorporateReportBranding = {
  organizationName: "Acme & Sons Ltd",
  logo: null,
  primaryColor: "#1f3c75",
};

async function open(
  data: PayRunPaysheetWorkbookData,
  branding = plain,
  generatedBy: string | null = null,
) {
  const buffer = await buildPayRunPaysheetXlsx(data, branding, { generatedBy });
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const sheet = workbook.getWorksheet("Paysheet")!;
  let headerRow = 0;
  sheet.eachRow((line, number) => {
    if (line.getCell(1).value === "Emp. no.") headerRow = number;
  });
  return { workbook, sheet, headerRow };
}

describe("payroll register sheet", () => {
  it.each([1, 12, 50, 300])("keeps every amount and total for %i employees", async (count) => {
    const data = registerData(Array.from({ length: count }, (_, i) => row(i)));
    const { sheet, headerRow } = await open(data);
    const first = headerRow + 1;
    const totals = first + count;

    data.rows.forEach((expected, offset) => {
      MONEY_KEYS.forEach((key, index) => {
        expect(sheet.getRow(first + offset).getCell(5 + index).value).toBe(expected[key]);
      });
    });
    MONEY_KEYS.forEach((key, index) => {
      const letter = "EFGHIJKLM"[index];
      const cell = sheet.getRow(totals).getCell(5 + index);
      expect(cell.formula).toBe(`SUM(${letter}${first}:${letter}${totals - 1})`);
      expect(cell.result).toBe(data.totals[key]);
    });
    expect(sheet.getRow(totals).getCell(2).value).toBe("Total");
  });

  it("takes the header figures from the totals row", async () => {
    const data = registerData([row(0), row(1)]);
    const { sheet, headerRow } = await open(data);
    const totals = headerRow + 3;
    const found: Record<string, number> = {};
    for (let r = 1; r < headerRow; r += 1) {
      sheet.getRow(r).eachCell((cell) => {
        if (cell.formula && cell.isMerged && cell.master === cell) {
          found[cell.formula] = cell.result as number;
        }
      });
    }
    expect(found).toEqual({
      [`G${totals}`]: data.totals.grossPay,
      [`L${totals}`]: data.totals.totalDeductions,
      [`M${totals}`]: data.totals.netPay,
    });
  });

  it("repeats only the headings, freezes names and allows sort and filter", async () => {
    const { sheet, headerRow } = await open(registerData([row(0), row(1)]));
    expect(sheet.pageSetup.printTitlesRow).toBe(`${headerRow - 1}:${headerRow}`);
    expect(sheet.pageSetup.fitToHeight).toBe(0);
    expect(sheet.views[0]).toMatchObject({ state: "frozen", xSplit: 2, ySplit: headerRow });
    expect(sheet.autoFilter).toBe(`A${headerRow}:M${headerRow + 2}`);
    const protection = (sheet as unknown as { sheetProtection: Record<string, unknown> })
      .sheetProtection;
    expect(protection.sort).toBe(true);
    expect(protection.autoFilter).toBe(true);
    expect(sheet.headerFooter.oddFooter).toContain("Page &P of &N");
    // A literal ampersand must be doubled or Excel reads it as a code.
    expect(sheet.headerFooter.oddHeader).toContain("Acme && Sons Ltd");
  });

  it("keeps leading zeros and shows no currency text in amounts", async () => {
    const { sheet, headerRow } = await open(registerData([row(0)]));
    expect(sheet.getRow(headerRow + 1).getCell(1).value).toBe("0001");
    expect(sheet.getRow(headerRow + 1).getCell(5).numFmt).not.toContain("TTD");
  });

  it("does not build a self-referencing total when nobody is included", async () => {
    const { sheet, headerRow } = await open(registerData([]));
    expect(sheet.getRow(headerRow + 2).getCell(13).value).toBe(0);
  });

  it("embeds a logo in proportion, whatever its type", async () => {
    const webp = await sharp({
      create: { width: 900, height: 300, channels: 4, background: "#1f3c75" },
    })
      .webp()
      .toBuffer();
    const logo = await prepareReportLogo(webp);
    expect(logo.width / logo.height).toBeCloseTo(3, 1);
    const { sheet } = await open(registerData([row(0)]), { ...plain, logo });
    expect(sheet.getImages()).toHaveLength(1);
  });

  it("gives every tab the same header, headings and print setup", async () => {
    const excluded = { ...row(1), isExcluded: true, exclusionReason: "No active contract" };
    const { workbook } = await open(
      registerData([row(0), row(2)], { excludedRows: [excluded], excludedCount: 1 }),
      { ...plain, logo: { bytes: await sharp({ create: { width: 90, height: 51, channels: 4, background: "#1f3c75" } }).png().toBuffer(), width: 90, height: 51 } },
      "Jane Doe",
    );
    const titles = ["Payroll Register", "NIS Contributions", "Bank Disbursement", "Excluded Employees"];
    workbook.worksheets.forEach((sheet, index) => {
      const colours = new Set<string | undefined>();
      const texts: string[] = [];
      for (let r = 1; r <= 11; r += 1) {
        sheet.getRow(r).eachCell((cell) => {
          if (typeof cell.value === "string") texts.push(cell.value);
        });
      }
      sheet.getRow(12).eachCell((cell) =>
        colours.add((cell.fill as { fgColor?: { argb?: string } }).fgColor?.argb),
      );
      expect(texts, sheet.name).toContain(titles[index]);
      expect(texts, sheet.name).toContain("PAY-000050");
      expect(texts.some((value) => /Generated .+ by Jane Doe$/.test(value)), sheet.name).toBe(true);
      expect([...colours], sheet.name).toEqual(["FF1F3C75"]);
      expect(sheet.getImages(), sheet.name).toHaveLength(1);
      expect(sheet.pageSetup.printTitlesRow).toBe("11:12");
      expect(sheet.headerFooter.oddFooter).toContain("by Jane Doe");
      expect(sheet.views[0]).toMatchObject({ state: "frozen", xSplit: 2, ySplit: 12 });
    });
  });

  it("fills only the NIS weeks a row covers", async () => {
    const data = registerData([row(0)]);
    data.nisRows = [
      { ...data.nisRows[0]!, weeksInPeriod: 2, activeWeekSlots: [false, true, false, true, false] },
    ];
    const { workbook } = await open(data);
    const line = workbook.getWorksheet("NIS contributions")!.getRow(13);
    expect([9, 10, 11, 12, 13].map((c) => line.getCell(c).value)).toEqual([0, 57.85, 0, 57.85, 0]);
    expect(line.getCell(19).formula).toBe("SUM(I13:M13)");
    expect(line.getCell(19).result).toBe(115.7);
    expect(line.getCell(20).result).toBe(231.4);
    expect(line.getCell(21).result).toBe(347.1);
  });

  it("stores formula results on every sheet", async () => {
    const { workbook } = await open(registerData([row(0), row(1)]));
    for (const sheet of workbook.worksheets) {
      sheet.eachRow((line) =>
        line.eachCell((cell) => {
          if (cell.formula) expect(typeof cell.result).toBe("number");
        }),
      );
    }
  });
});

describe("corporate palette", () => {
  it.each(["#ffe066", "#9be7ff", "#1f3c75", "#000000"])(
    "keeps white headings readable on %s",
    (color) => {
      const strong = `#${corporatePalette(color).strong.slice(2)}`;
      expect(whiteTextContrast(strong)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe("wrappedLineCount", () => {
  it("counts whole-word wraps", () => {
    expect(wrappedLineCount("Director", 20)).toBe(1);
    expect(wrappedLineCount("Senior Manager Corporate Services", 20)).toBe(2);
    expect(wrappedLineCount("", 20)).toBe(1);
  });
});
