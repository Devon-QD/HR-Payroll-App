import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

import { corporatePalette, styleCorporatePlainSheet } from "@/src/lib/xlsx-corporate-report";
import {
  FIRST_CITIZENS_MANUAL_ENTRY_COLUMNS,
  buildFirstCitizensManualWorkbook,
} from "@/src/modules/payroll/lib/first-citizens-export";
import {
  PAYROLL_DISBURSEMENT_COLUMNS,
  buildPayrollDisbursementXlsx,
  type PayrollDisbursementRow,
} from "@/src/modules/payroll/lib/payroll-disbursement-export";
import { spreadsheetToCsv } from "@/src/modules/registry/lib/import-xlsx";
import { addReportSheets, buildStyledReportXlsx } from "@/src/modules/reports/lib/export-xlsx";

async function load(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return workbook;
}

vi.mock("server-only", () => ({}));

/** Text of a sheet's own cells, each merged block once. */
function texts(sheet: ExcelJS.Worksheet): string[] {
  const out: string[] = [];
  sheet.eachRow((row) =>
    row.eachCell((cell) => {
      if (cell.master === cell && typeof cell.value === "string") out.push(cell.value);
    }),
  );
  return out;
}

describe("summary tiles", () => {
  it("reads a measure's tile from its own row", async () => {
    const sheet = (
      await load(
        await buildStyledReportXlsx({
          tables: [
            {
              title: "Overview",
              emphasis: "figure",
              columns: [
                { header: "Measure", key: "measure", width: 30 },
                { header: "Figure", key: "figure", kind: "number", plainWhole: true },
                { header: "Note", key: "note", width: 30 },
              ],
              rows: [
                { measure: "Staff", figure: 64 },
                { measure: "Joined", figure: 6 },
              ],
            },
          ],
        }),
      )
    ).worksheets[0]!;
    const found: number[] = [];
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.formula && cell.master === cell) {
          expect(sheet.getCell(cell.formula).value).toBe(cell.result);
          found.push(cell.result as number);
        }
      }),
    );
    expect(found).toEqual([64, 6]);
  });

  it("says each fact once, on a tile or in the small line", async () => {
    const sheet = (
      await load(
        await buildStyledReportXlsx({
          tables: [
            {
              title: "Documents",
              metadata: ["Scope", "Status", "Checked", "Owner", "Source"].map((label) => ({
                label,
                value: `${label} value`,
              })),
              columns: ["a", "b", "c", "d", "e"].map((key) => ({ header: key, key, width: 24 })),
              rows: [{ a: "x" }],
            },
          ],
        }),
      )
    ).worksheets[0]!;
    const all = texts(sheet).join("\n");
    for (const label of ["Scope", "Status", "Checked", "Owner", "Source"]) {
      expect(all.split(`${label} value`)).toHaveLength(2);
    }
  });
});

describe("layout with real report shapes", () => {
  const logo = { bytes: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), width: 90, height: 51 };
  it.each([
    [[40, 18]],
    [[10, 40, 18, 18]],
    [[48, 14, 14]],
    [[12, 48, 10]],
    [[24, 24, 24, 24, 24, 24]],
  ])("puts the logo at the left for columns of %j", async (widths) => {
    const sheet = (
      await load(
        await buildStyledReportXlsx({
          branding: { organizationName: "Acme", logo, primaryColor: null },
          tables: [
            {
              title: "Report",
              columns: widths.map((width, i) => ({ header: `H${i}`, key: `k${i}`, width })),
              rows: [Object.fromEntries(widths.map((width, i) => [`k${i}`, "word ".repeat(width / 5)]))],
            },
          ],
        }),
      )
    ).worksheets[0]!;
    expect(sheet.getImages()[0]!.range.tl.nativeCol).toBeLessThan(2);
    // The first row belongs to the band: its first column is left white.
    expect(sheet.getRow(1).getCell(1).fill).toBeUndefined();
    expect(sheet.getRow(1).getCell(widths.length).fill).toBeDefined();
  });

  it("says a report's own count once", async () => {
    const sheet = (
      await load(
        await buildStyledReportXlsx({
          tables: [
            {
              title: "Contracts",
              metadata: [
                { label: "Window", value: "All" },
                { label: "Contracts", value: "2" },
                { label: "Expired", value: "0" },
              ],
              columns: ["a", "b", "c"].map((key) => ({ header: key, key, width: 30 })),
              rows: [{ a: "x" }, { a: "y" }],
            },
          ],
        }),
      )
    ).worksheets[0]!;
    const all = texts(sheet);
    expect(all).toContain("Expired");
    expect(all.filter((text) => /Contracts/.test(text))).toEqual(["Contracts", "Contracts"]);
    expect(all).not.toContain("Records");
  });
});

describe("files read back by the app or a bank", () => {
  it("keeps a template's headings on row 1, so the upload still reads them", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("People");
    sheet.columns = [{ header: "First name" }, { header: "NIS number", style: { numFmt: "@" } }];
    styleCorporatePlainSheet(sheet, {
      palette: corporatePalette("#247985"),
      columnCount: 2,
      rowCount: 0,
      frozenColumns: 0,
    });
    addReportSheets(
      workbook,
      [{ title: "How to fill it in", columns: [{ header: "Note", key: "note" }], rows: [{ note: "x" }] }],
      {},
    );
    sheet.getRow(2).values = ["Ann", "0012"];
    const data = await workbook.xlsx.writeBuffer();
    const read = await spreadsheetToCsv(data as unknown as ArrayBuffer);
    expect(read).toEqual({ sheet: "People", csv: "First name,NIS number\nAnn,0012" });
  });

  it("keeps the disbursement schema on row 1 and leading zeros in accounts", async () => {
    const row = Object.fromEntries(
      PAYROLL_DISBURSEMENT_COLUMNS.map((key) => [key, "x"]),
    ) as unknown as PayrollDisbursementRow;
    const workbook = await load(
      await buildPayrollDisbursementXlsx([
        { ...row, accountNumber: "0012", netPay: 10, allocationAmount: 10 },
      ]),
    );
    const sheet = workbook.getWorksheet("Disbursements")!;
    expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual([...PAYROLL_DISBURSEMENT_COLUMNS]);
    const account = PAYROLL_DISBURSEMENT_COLUMNS.indexOf("accountNumber") + 1;
    expect(sheet.getRow(2).getCell(account).value).toBe("0012");
    expect(workbook.getWorksheet("Summary")!.getCell("B9").value).toBe(10);
  });

  it("keeps the bank's columns in order on the First Citizens worksheet", async () => {
    const workbook = await load(
      await buildFirstCitizensManualWorkbook({
        entries: [
          {
            individualName: "Ann Bee",
            individualId: "0007",
            abaNumber: "000900001",
            accountNumber: "0012345",
            paymentType: "Savings",
            purposeCode: "PAY",
            amount: 1234.5,
            addenda: "Payroll",
          },
        ],
        control: {
          organizationName: "Acme",
          payrollPeriod: "December 2026",
          effectiveDate: "2026-12-28",
          debitAccountMasked: "xxx5620",
          employeeCount: 1,
          entryCount: 1,
          batchTotal: 1234.5,
          exportedBy: "Jane Doe",
          exportedAt: "2026-12-27T00:00:00.000Z",
          batchReference: "ACH-1",
          documentLabel: "Worksheet",
          globalAddenda: "Payroll",
          discretionaryData: "",
          entryDescription: "Salary",
          transactionType: "Credit",
          purposeCode: "PAY",
          currencyCode: "TTD",
        },
      }),
    );
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "Bank Header",
      "Manual Entry",
      "Control Summary",
    ]);
    const sheet = workbook.getWorksheet("Manual Entry")!;
    const heading = Number(sheet.pageSetup.printTitlesRow!.split(":")[1]);
    expect((sheet.getRow(heading).values as unknown[]).slice(1)).toEqual([
      ...FIRST_CITIZENS_MANUAL_ENTRY_COLUMNS,
    ]);
    expect((sheet.getRow(heading + 1).values as unknown[]).slice(1)).toEqual([
      "Ann Bee", "0007", "000900001", "0012345", "Savings", "PAY", 1234.5, "Payroll",
    ]);
  });
});
