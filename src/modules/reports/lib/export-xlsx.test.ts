import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { reportTableToCsvMatrix, type ReportExportTable } from "./report-export-table";
import { buildStyledReportXlsx } from "./export-xlsx";
import {
  buildInsightsExportTables,
  buildJournalExportTables,
  buildOverviewExportTables,
} from "./summary-report-tables";

const at = new Date("2026-12-13T01:30:00.000Z"); // 9:30 pm on 12 Dec in Trinidad

async function open(tables: ReportExportTable[], generatedBy = "Jane Doe") {
  const workbook = new ExcelJS.Workbook();
  const buffer = await buildStyledReportXlsx({ tables, generatedBy, generatedAt: at });
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return workbook;
}

/** Cells of the row that starts with, or contains, the given text. */
function rowWith(sheet: ExcelJS.Worksheet, text: string): ExcelJS.Row {
  let found: ExcelJS.Row | undefined;
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      if (!found && cell.value === text) found = row;
    });
  });
  if (!found) throw new Error(`No row with ${text}`);
  return found;
}

const allText = (sheet: ExcelJS.Worksheet) => {
  const out: string[] = [];
  sheet.eachRow((row) => row.eachCell((cell) => out.push(String(cell.text))));
  return out.join("\n");
};

const payroll: ReportExportTable = {
  title: "Posted payroll",
  sheetName: "Payroll register",
  metadata: [
    { label: "Period", value: "December 2026" },
    { label: "Scope", value: "All employees" },
  ],
  groups: { employeeNumber: "Employee information", grossPay: "Pay" },
  summary: ["grossPay"],
  columns: [
    { header: "Emp #", key: "employeeNumber" },
    { header: "Employee", key: "employeeName", width: 28 },
    { header: "Started", key: "started", kind: "date" },
    { header: "Approved", key: "approved", kind: "datetime" },
    { header: "Gross", key: "grossPay", kind: "currency" },
  ],
  rows: [
    { employeeNumber: "0007", employeeName: "Ann Bee", started: "2026-12-01", approved: "2026-12-02T02:15:00.000Z", grossPay: 100.1 },
    { employeeNumber: "0008", employeeName: "Cy Dee", started: "", approved: "2026-12-05T00:00:00.000Z", grossPay: 200.2 },
  ],
  subtotalRows: [{ employeeName: "STAFF SUBTOTAL", grossPay: 300.3 }],
  totalsRow: { employeeName: "TOTAL", grossPay: 300.3 },
};

describe("report workbook", () => {
  it("shows who generated it, the period and full headings", async () => {
    const sheet = (await open([payroll])).getWorksheet("Payroll register")!;
    const text = allText(sheet);
    expect(text).toContain("by Jane Doe");
    expect(text).toContain("12 Dec 2026");
    expect(text).toContain("December 2026");
    expect(text).toContain("Emp. no.");
    expect(sheet.headerFooter.oddFooter).toContain("by Jane Doe");
    expect(sheet.pageSetup.fitToWidth).toBe(1);
  });

  it("keeps leading zeros, blanks, whole days and Trinidad times", async () => {
    const sheet = (await open([payroll])).worksheets[0]!;
    const ann = rowWith(sheet, "Ann Bee");
    expect(ann.getCell(1).value).toBe("0007");
    expect((ann.getCell(3).value as Date).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect((ann.getCell(4).value as Date).toISOString()).toBe("2026-12-01T22:15:00.000Z");
    const cy = rowWith(sheet, "Cy Dee");
    expect(cy.getCell(3).value).toBeNull();
    expect((cy.getCell(4).value as Date).toISOString()).toBe("2026-12-05T00:00:00.000Z");
  });

  it("totals the rows without counting subtotals twice", async () => {
    const sheet = (await open([payroll])).worksheets[0]!;
    const first = rowWith(sheet, "Ann Bee").number;
    const total = rowWith(sheet, "Total");
    expect(total.number).toBe(first + 3);
    expect(total.getCell(5).value).toEqual({
      formula: `SUM(E${first}:E${first + 1})`,
      result: 300.3,
    });
    // The figure at the top reads the totals row.
    const figures: string[] = [];
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.formula && row.number < first) figures.push(cell.formula);
      }),
    );
    expect(figures[0]).toBe(`E${total.number}`);
  });

  it("writes a total that is not the sum of the rows as a plain number", async () => {
    const sheet = (
      await open([{ ...payroll, subtotalRows: [], totalsRow: { grossPay: 999 } }])
    ).worksheets[0]!;
    expect(rowWith(sheet, "Total").getCell(5).value).toBe(999);
  });

  it("never adds different currencies together", async () => {
    const table: ReportExportTable = {
      title: "Year-end",
      sumColumns: ["net"],
      columns: [
        { header: "Currency", key: "currency" },
        { header: "Net", key: "net", kind: "currency" },
      ],
      rows: [
        { currency: "TTD", net: 5 },
        { currency: "USD", net: 7 },
      ],
    };
    expect(allText((await open([table])).worksheets[0]!)).not.toMatch(/^Total$/m);
    const single = { ...table, rows: [{ currency: "TTD", net: 5 }] };
    expect(allText((await open([single])).worksheets[0]!)).toMatch(/^Total$/m);
  });

  it("says so when a report is empty", async () => {
    const sheet = (
      await open([{ title: "Payment exceptions", emptyMessage: "No payment exceptions.", columns: payroll.columns, rows: [] }])
    ).worksheets[0]!;
    expect(allText(sheet)).toContain("No payment exceptions.");
  });

  it("copes with one column, long titles, very long text and repeated sheet names", async () => {
    const table: ReportExportTable = {
      title: "Prior-employment verification exceptions for every employee",
      sheetName: "A/B: exceptions [all]",
      columns: [{ header: "Detail", key: "detail" }],
      rows: [{ detail: "word ".repeat(3000) }],
    };
    const wide = { ...table, columns: [...table.columns, { header: "Other", key: "other" }] };
    const workbook = await open([wide, wide]);
    expect(new Set(workbook.worksheets.map((sheet) => sheet.name)).size).toBe(2);
    workbook.worksheets[0]!.eachRow((row) => expect(row.height).toBeLessThanOrEqual(409));
    await expect(open([table])).resolves.toBeTruthy();
  });

  it("leaves the CSV order as it was: rows, subtotals, total", () => {
    const { headers, rows } = reportTableToCsvMatrix(payroll);
    expect(headers[0]).toBe("Emp #");
    expect(rows.map((row) => row[1])).toEqual(["Ann Bee", "Cy Dee", "STAFF SUBTOTAL", "TOTAL"]);
  });
});

describe("summary reports", () => {
  const months = ["2026-11", "2026-12"];
  const insights = {
    months,
    people: {
      headcountNow: 12,
      headcountByMonth: [11, 12],
      startersByMonth: [0, 1],
      leaversByMonth: [0, 0],
      turnoverPercent: 0,
      leaversInPeriod: 0,
      firstYearLeavers: 0,
      averageServiceYears: 3.5,
      byDepartment: [{ label: "Finance", value: 12, href: "/people?departmentId=d1" }],
    },
    leave: { daysByMonth: [1.5, 2], byType: [{ label: "Vacation", value: 3.5 }] },
    payroll: {
      grossByMonth: [10, 20],
      netByMonth: [8, 16],
      byDepartment: [{ label: "Finance", value: 30 }],
      totalGross: 30,
    },
    expenses: null,
    endingSoon: [],
  };

  it("leaves pay out of Insights for people who may not see it", async () => {
    const open_ = buildInsightsExportTables({ current: insights, previous: insights });
    expect(open_.map((table) => table.sheetName)).toContain("Gross pay by department");
    expect(open_[0]!.sheetName).toBe("Key figures");
    expect(open_[0]!.rows.map((row) => row.measure)).toContain("Average month's payroll");
    const closedView = { ...insights, payroll: null };
    const closed = buildInsightsExportTables({ current: closedView, previous: closedView });
    expect(closed[0]!.rows.map((row) => row.measure)).not.toContain("Payroll cost (gross)");
    expect(closed.map((table) => table.sheetName)).not.toContain("Gross pay by department");
    expect(closed[1]!.columns.map((column) => column.key)).not.toContain("gross");
    const workbook = await open(closed);
    expect(workbook.worksheets.map(allText).join("\n")).not.toMatch(/gross|net pay/i);
  });

  it("builds the Board pack without payroll or assets when they are hidden", async () => {
    const tables = buildOverviewExportTables({
      asOf: at.toISOString(),
      people: { headcount: 12, byDepartment: [{ name: "Finance", count: 12 }], startersThisYear: 1, leaversThisYear: 0, onLeaveToday: 0, leaveDaysThisYear: 3.5, contractsEnding90: 2 },
      payroll: null,
      service: { openHelpRequests: 4 },
      assets: null,
    });
    expect(tables.map((table) => table.sheetName)).toEqual(["Overview", "Staff by department"]);
    expect(allText((await open(tables)).worksheets[0]!)).not.toContain("Purchase value");
  });

  it("writes a journal whose sides both add up", async () => {
    const tables = buildJournalExportTables({
      title: "December 2026",
      journalNumber: "PAY-2026-12",
      date: "2026-12-31",
      settings: { splitByDepartment: false },
      journals: [
        {
          currency: "TTD",
          payslipCount: 1,
          lines: [
            { accountCode: "5000", accountName: "Salaries", costCentre: "", memo: "Pay", debit: 100, credit: 0 },
            { accountCode: "2100", accountName: "Net pay", costCentre: "", memo: "Pay", debit: 0, credit: 100 },
          ],
          totalDebit: 100,
          totalCredit: 100,
          balanced: true,
          unbalancedPayslips: 0,
        },
      ],
    } as unknown as Parameters<typeof buildJournalExportTables>[0]);
    const total = rowWith((await open(tables)).worksheets[0]!, "Total");
    const results = (total.values as unknown[])
      .filter((value): value is { result: number } => typeof value === "object" && value !== null && "result" in value)
      .map((value) => value.result);
    expect(results).toEqual([100, 100]);
  });
});
