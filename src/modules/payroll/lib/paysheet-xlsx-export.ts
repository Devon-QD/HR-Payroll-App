import {
  CORPORATE_TILE_INTEGER_FORMAT,
  applyCorporateColumnWidths,
  applyCorporatePageSetup,
  corporatePalette,
  corporateTotalsRow,
  writeCorporateHeader,
  writeCorporateTable,
  xlsxColumnLetter,
  type CorporateColumn,
  type CorporateColumnGroup,
  type CorporateReportBranding,
} from "@/src/lib/xlsx-corporate-report";
import type {
  PayRunPaysheetRow,
  PayRunPaysheetWorkbookData,
} from "@/src/modules/payroll/data/get-pay-run-paysheet";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import type {
  PaysheetBankExportRow,
  PaysheetNisExportRow,
} from "@/src/modules/payroll/lib/paysheet-export-data";
import { sanitizeReportFileName } from "@/src/modules/reports/lib/export-xlsx";
import { formatReportGeneratedAt } from "@/src/modules/reports/lib/report-print";

/** Max contribution weeks shown as columns (Monday weeks in a month). */
export const PAYSHEET_XLSX_MAX_WEEKS = 5;

type Workbook = import("exceljs").Workbook;
type Worksheet = import("exceljs").Worksheet;

async function loadExcelJS() {
  const mod = await import("exceljs");
  return mod.default ?? mod;
}

const PREVIEW_LABEL = "DRAFT / PREVIEW — NOT POSTED";
const CONFIDENTIALITY = "Confidential";

const RUN_KIND_LABEL: Record<string, string> = {
  REGULAR: "Regular run",
  CORRECTION: "Correction run",
  OFF_CYCLE: "Off-cycle run",
};

/** Same on every tab of one workbook. */
type WorkbookContext = {
  data: PayRunPaysheetWorkbookData;
  branding: CorporateReportBranding;
  /** "Generated 12 Dec 2026, 4:50 pm by Jane Doe" */
  generated: string;
};

const text = <Row>(
  header: string,
  value: (row: Row) => string,
  minWidth: number,
  maxWidth: number,
): CorporateColumn<Row> => ({ header, kind: "text", value, minWidth, maxWidth });

const employeeNumber = <Row>(
  value: (row: Row) => string,
  minWidth: number,
): CorporateColumn<Row> => ({ ...text("Emp. no.", value, minWidth, 16), quiet: true });

const money = <Row>(
  header: string,
  value: (row: Row) => number,
  options: Partial<CorporateColumn<Row>> = {},
): CorporateColumn<Row> => ({
  header,
  kind: "money",
  value,
  minWidth: 12,
  maxWidth: 24,
  ...options,
});

const people = (count: number) =>
  `${count} ${count === 1 ? "employee" : "employees"}`;

/** "2026-12-01" → "1 Dec 2026". */
function formatPeriodDate(iso: string): string {
  return new Date(`${iso}T12:00:00.000Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * One tab in the shared corporate style. Summary figures read the totals row,
 * so they can never disagree with it.
 */
function buildReportSheet<Row>(
  workbook: Workbook,
  context: WorkbookContext,
  input: {
    sheetName: string;
    title: string;
    groups: CorporateColumnGroup<Row>[];
    rows: Row[];
    /** Extra facts for the small line under the title. */
    facts: string[];
    /** How many, on the first tile. */
    count: { label: string; value: number };
    /** Tile label and the column whose total it shows. */
    summary: Array<{ label: string; column: number }>;
    /** Another count beside the first. */
    secondCount?: { label: string; value: number };
    totalLabelCol: number | null;
    emptyMessage: string;
  },
): Worksheet {
  const { data, branding, generated } = context;
  const sheet = workbook.addWorksheet(input.sheetName);
  const palette = corporatePalette(branding.primaryColor);
  sheet.properties.tabColor = { argb: palette.strong };

  const columns = input.groups.flatMap((group) => group.columns);
  applyCorporateColumnWidths(sheet, columns, input.rows);

  const previewLabel = data.isPreview ? PREVIEW_LABEL : null;
  const tableStart = writeCorporateHeader(workbook, sheet, {
    branding,
    palette,
    columnCount: columns.length,
    title: input.title,
    reference: data.runNumber,
    confidentiality: CONFIDENTIALITY,
    subtitle: [
      data.periodName,
      data.statusLabel,
      RUN_KIND_LABEL[data.runKind] ?? data.runKind,
    ].join("  ·  "),
    details: [
      `Pay period ${formatPeriodDate(data.periodStart)} to ${formatPeriodDate(data.periodEnd)}`,
      `Currency: ${data.currency}`,
      ...input.facts,
      generated,
    ],
    previewLabel,
    tiles: [
      { ...input.count, numFmt: CORPORATE_TILE_INTEGER_FORMAT, optional: true },
      ...(input.secondCount
        ? [{ ...input.secondCount, numFmt: CORPORATE_TILE_INTEGER_FORMAT, optional: true }]
        : []),
      ...input.summary.map(({ label, column }) => ({
        label,
        value: columns[column - 1]!.total ?? 0,
        formula: (start: number) =>
          `${xlsxColumnLetter(column)}${corporateTotalsRow(start, input.rows.length)}`,
      })),
    ],
  });

  const table = writeCorporateTable(sheet, {
    startRow: tableStart,
    groups: input.groups,
    rows: input.rows,
    palette,
    totalLabelCol: input.totalLabelCol,
    emptyMessage: input.emptyMessage,
  });

  applyCorporatePageSetup(sheet, {
    columnCount: columns.length,
    ...table,
    frozenColumns: 2,
    continuation: {
      left: branding.organizationName,
      right: `${input.title} · ${data.runNumber} · ${data.periodName}`,
    },
    footerLeft: `${CONFIDENTIALITY} · ${data.runNumber} · ${generated}`,
    previewLabel,
  });
  return sheet;
}

function buildRegisterSheet(workbook: Workbook, context: WorkbookContext) {
  const { data } = context;
  const amount = (
    header: string,
    key: keyof typeof data.totals & keyof PayRunPaysheetRow,
    emphasis = false,
  ) =>
    money<PayRunPaysheetRow>(header, (row) => row[key], {
      total: data.totals[key],
      emphasis,
    });

  return buildReportSheet<PayRunPaysheetRow>(workbook, context, {
    sheetName: "Paysheet",
    title: "Payroll Register",
    rows: data.rows,
    groups: [
      {
        label: "Employee information",
        columns: [
          employeeNumber((row) => row.employeeNumber, 12),
          text("Employee", (row) => row.employeeName, 20, 28),
          text("Department", (row) => row.departmentName ?? "", 14, 22),
          text("Job title", (row) => row.jobTitle ?? "", 14, 24),
        ],
      },
      {
        label: "Earnings",
        columns: [
          amount("Basic salary", "baseSalary"),
          amount("Allowances", "allowancesTotal"),
          amount("Gross\nearnings", "grossPay"),
        ],
      },
      {
        label: "Deductions",
        columns: [
          amount("PAYE", "paye"),
          amount("Employee\nNIS", "nisEmployee"),
          amount("Health\nsurcharge", "healthSurcharge"),
          amount("Other\ndeductions", "otherDeductions"),
          amount("Total\ndeductions", "totalDeductions"),
        ],
      },
      { label: "Net pay", columns: [amount("Net salary", "netPay", true)] },
    ],
    facts: [`${people(data.excludedCount)} excluded`],
    count: { label: "Employees", value: data.includedCount },
    summary: [
      { label: "Gross payroll", column: 7 },
      { label: "Total deductions", column: 12 },
      { label: "Net payroll", column: 13 },
    ],
    totalLabelCol: 2,
    emptyMessage: "No employees are included in this pay run.",
  });
}

/** Whether a contribution week (1-based) is paid on this row. */
function isActiveWeek(row: PaysheetNisExportRow, week: number): boolean {
  return row.activeWeekSlots != null
    ? Boolean(row.activeWeekSlots[week - 1])
    : week <= row.weeksInPeriod;
}

function buildNisSheet(workbook: Workbook, context: WorkbookContext) {
  const { data } = context;
  type Row = PaysheetNisExportRow;
  const weeks = Array.from({ length: PAYSHEET_XLSX_MAX_WEEKS }, (_, i) => i + 1);

  const activeWeeks = (row: Row) =>
    weeks.filter((week) => isActiveWeek(row, week)).length;
  const employee = (row: Row) => roundToCents(row.employeeWeekly * activeWeeks(row));
  const employer = (row: Row) => roundToCents(row.employerWeekly * activeWeeks(row));
  const sum = (value: (row: Row) => number) =>
    data.nisRows.reduce((total, row) => roundToCents(total + value(row)), 0);

  // Columns: 8 details, then employee weeks, employer weeks and the totals.
  const employeeFrom = 9;
  const employerFrom = employeeFrom + PAYSHEET_XLSX_MAX_WEEKS;
  const employeeCol = employerFrom + PAYSHEET_XLSX_MAX_WEEKS;
  const employerCol = employeeCol + 1;
  const weekSum = (from: number) => (row: number) =>
    `SUM(${xlsxColumnLetter(from)}${row}:${xlsxColumnLetter(from + PAYSHEET_XLSX_MAX_WEEKS - 1)}${row})`;
  const weekColumns = (weekly: (row: Row) => number) =>
    weeks.map((week) =>
      money<Row>(
        `Wk ${week}`,
        (row) => (isActiveWeek(row, week) ? weekly(row) : 0),
        { minWidth: 9 },
      ),
    );

  return buildReportSheet<Row>(workbook, context, {
    sheetName: "NIS contributions",
    title: "NIS Contributions",
    rows: data.nisRows,
    groups: [
      {
        label: "Employee information",
        columns: [
          employeeNumber((row) => row.employeeNumber, 12),
          text("Employee", (row) => row.employeeName, 18, 24),
          text("Period", (row) => row.periodLabel ?? "", 10, 17),
          text("Position", (row) => row.jobTitle ?? "", 10, 23),
        ],
      },
      {
        label: "Contribution rate",
        columns: [
          text("Class", (row) => row.classLabel, 7, 10),
          {
            header: "Weeks",
            kind: "integer",
            value: (row) => row.weeksInPeriod,
            minWidth: 8,
            maxWidth: 10,
          },
          money("Employee\nweekly", (row) => row.employeeWeekly),
          money("Employer\nweekly", (row) => row.employerWeekly),
        ],
      },
      {
        label: "Employee contribution",
        columns: weekColumns((row) => row.employeeWeekly),
      },
      {
        label: "Employer contribution",
        columns: weekColumns((row) => row.employerWeekly),
      },
      {
        label: "Period totals",
        columns: [
          money("Employee\ntotal", employee, {
            formula: weekSum(employeeFrom),
            total: sum(employee),
          }),
          money("Employer\ntotal", employer, {
            formula: weekSum(employerFrom),
            total: sum(employer),
          }),
          money("NIS\npayment", (row) => roundToCents(employee(row) + employer(row)), {
            formula: (row) =>
              `${xlsxColumnLetter(employeeCol)}${row}+${xlsxColumnLetter(employerCol)}${row}`,
            total: roundToCents(sum(employee) + sum(employer)),
            emphasis: true,
          }),
        ],
      },
    ],
    facts: [],
    count: {
      label: "Employees",
      value: new Set(data.nisRows.map((row) => row.employeeNumber)).size,
    },
    summary: [
      { label: "Employee NIS", column: employeeCol },
      { label: "Employer NIS", column: employerCol },
      { label: "Total NIS payment", column: employerCol + 1 },
    ],
    totalLabelCol: 2,
    emptyMessage: "No NIS contributions in this pay run.",
  });
}

function buildBankSheet(workbook: Workbook, context: WorkbookContext) {
  const { data } = context;
  type Row = PaysheetBankExportRow;

  return buildReportSheet<Row>(workbook, context, {
    sheetName: "Bank disbursement",
    title: "Bank Disbursement",
    rows: data.bankRows,
    groups: [
      {
        label: "Employee information",
        columns: [
          employeeNumber((row) => row.employeeNumber, 12),
          text("Employee", (row) => row.employeeName, 30, 36),
        ],
      },
      {
        label: "Bank details",
        columns: [
          text("Bank", (row) => row.bankName, 34, 40),
          // Text, so leading zeros survive.
          text("Account", (row) => row.accountNumber, 24, 34),
          text("Account type", (row) => row.accountType ?? "", 16, 20),
        ],
      },
      {
        label: "Payment",
        columns: [
          text("Split", (row) => row.splitType, 16, 20),
          money("Amount", (row) => row.amount, {
            minWidth: 18,
            emphasis: true,
            total: data.bankRows.reduce(
              (total, row) => roundToCents(total + row.amount),
              0,
            ),
          }),
        ],
      },
    ],
    facts: [people(new Set(data.bankRows.map((row) => row.employeeNumber)).size)],
    count: { label: "Payments", value: data.bankRows.length },
    summary: [{ label: "Total disbursement", column: 7 }],
    totalLabelCol: 2,
    emptyMessage: "No payments in this pay run.",
  });
}

function buildExcludedSheet(workbook: Workbook, context: WorkbookContext) {
  const { data } = context;
  return buildReportSheet<PayRunPaysheetRow>(workbook, context, {
    sheetName: "Excluded employees",
    title: "Excluded Employees",
    rows: data.excludedRows,
    groups: [
      {
        label: "Employee information",
        columns: [
          employeeNumber((row) => row.employeeNumber, 12),
          text("Employee", (row) => row.employeeName, 30, 36),
          text("Department", (row) => row.departmentName ?? "", 28, 34),
          text("Job title", (row) => row.jobTitle ?? "", 28, 34),
        ],
      },
      {
        label: "Exclusion",
        columns: [
          text("Status", () => "Excluded", 12, 14),
          text("Reason", (row) => row.exclusionReason ?? "—", 42, 48),
        ],
      },
    ],
    facts: ["Not part of the payroll totals"],
    count: { label: "Excluded employees", value: data.excludedCount },
    secondCount: { label: "Included employees", value: data.includedCount },
    summary: [],
    totalLabelCol: null,
    emptyMessage: "No employees were excluded from this pay run.",
  });
}

/** No password: this only guards formulas and headings against slips. */
async function protectFormulaSheet(sheet: Worksheet) {
  await sheet.protect("", {
    selectLockedCells: true,
    selectUnlockedCells: true,
    formatCells: true,
    formatColumns: true,
    formatRows: true,
    insertColumns: false,
    insertRows: false,
    deleteColumns: false,
    deleteRows: false,
    // Data cells are unlocked, so these work while totals stay protected.
    sort: true,
    autoFilter: true,
  });
}

/** Build the four-sheet paysheet workbook (register, NIS, banks, excluded) with live formulas. */
export async function buildPayRunPaysheetXlsx(
  data: PayRunPaysheetWorkbookData,
  branding: CorporateReportBranding = {
    organizationName: data.organizationName,
    logo: null,
    primaryColor: null,
  },
  options: { generatedBy?: string | null } = {},
): Promise<Buffer> {
  const ExcelJS = await loadExcelJS();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = options.generatedBy || branding.organizationName;
  workbook.created = new Date();

  const context: WorkbookContext = {
    data,
    branding,
    generated: `Generated ${formatReportGeneratedAt(workbook.created)}${
      options.generatedBy ? ` by ${options.generatedBy}` : ""
    }`,
  };

  for (const build of [
    buildRegisterSheet,
    buildNisSheet,
    buildBankSheet,
    buildExcludedSheet,
  ]) {
    await protectFormulaSheet(build(workbook, context));
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function payRunPaysheetXlsxFileName(data: PayRunPaysheetWorkbookData): string {
  return `${sanitizeReportFileName(
    `payroll-register-${data.runNumber}-${data.periodKey}`,
  )}.xlsx`;
}

export { sanitizeReportFileName };
