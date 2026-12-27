import ExcelJS from "exceljs";

import { toCsv } from "@/src/modules/payroll/lib/csv";
import type { PayslipPreview } from "@/src/modules/payroll/lib/payslip-preview";
import {
  corporatePalette,
  styleCorporatePlainSheet,
} from "@/src/lib/xlsx-corporate-report";
import { roundToCents } from "@/src/modules/payroll/lib/money";

/** Stable schema for bank-website / future ISO adapter consumers. */
export const PAYROLL_DISBURSEMENT_SCHEMA_VERSION = 2 as const;

export const PAYROLL_DISBURSEMENT_COLUMNS = [
  "schemaVersion",
  "runNumber",
  "periodKey",
  "periodEnd",
  "paymentDate",
  "employeeNumber",
  "employeeName",
  "nisNumber",
  "birNumber",
  "currency",
  "grossPay",
  "paye",
  "nisEmployee",
  "healthSurcharge",
  "netPay",
  "bankName",
  "branchName",
  "accountNumber",
  "accountName",
  "accountType",
  "splitType",
  "allocationAmount",
] as const;

export type PayrollDisbursementColumn =
  (typeof PAYROLL_DISBURSEMENT_COLUMNS)[number];

export type PayrollDisbursementRow = {
  schemaVersion: typeof PAYROLL_DISBURSEMENT_SCHEMA_VERSION;
  runNumber: string;
  periodKey: string;
  periodEnd: string;
  paymentDate: string;
  employeeNumber: string;
  employeeName: string;
  nisNumber: string | null;
  birNumber: string | null;
  currency: string;
  grossPay: number;
  paye: number;
  nisEmployee: number;
  healthSurcharge: number;
  netPay: number;
  bankName: string;
  branchName: string | null;
  accountNumber: string | null;
  accountName: string | null;
  /** SAVINGS | CHEQUING — ACH Payment Type source. */
  accountType: string | null;
  splitType: string;
  allocationAmount: number;
};

export type PayrollDisbursementAllocationInput = {
  bankName: string;
  branchName?: string | null;
  accountNumber: string | null;
  accountName?: string | null;
  accountType?: string | null;
  splitType: string;
  allocationAmount: number;
};

export type PayrollDisbursementEmployeeInput = {
  employeeNumber: string;
  employeeName: string;
  nisNumber?: string | null;
  birNumber?: string | null;
  currency: string;
  grossPay: number;
  paye: number;
  nisEmployee: number;
  healthSurcharge: number;
  netPay: number;
  allocations: readonly PayrollDisbursementAllocationInput[];
};

export type PayrollDisbursementRunMeta = {
  runNumber: string;
  periodKey: string;
  /** ISO date (YYYY-MM-DD). */
  periodEnd: string;
  /** ISO date used as suggested payment / value date (defaults to period end). */
  paymentDate: string;
};

export type PayrollDisbursementSummary = {
  employeeCount: number;
  allocationCount: number;
  totalAllocationAmount: number;
  totalNetPay: number;
};

function isoDate(value: Date | string): string {
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
}

/**
 * One row per bank allocation with amount > 0 (schema v1).
 */
export function buildPayrollDisbursementRows(input: {
  run: PayrollDisbursementRunMeta;
  employees: readonly PayrollDisbursementEmployeeInput[];
}): PayrollDisbursementRow[] {
  const rows: PayrollDisbursementRow[] = [];

  for (const employee of input.employees) {
    for (const allocation of employee.allocations) {
      if (allocation.allocationAmount <= 0) {
        continue;
      }
      rows.push({
        schemaVersion: PAYROLL_DISBURSEMENT_SCHEMA_VERSION,
        runNumber: input.run.runNumber,
        periodKey: input.run.periodKey,
        periodEnd: input.run.periodEnd,
        paymentDate: input.run.paymentDate,
        employeeNumber: employee.employeeNumber,
        employeeName: employee.employeeName,
        nisNumber: employee.nisNumber?.trim() || null,
        birNumber: employee.birNumber?.trim() || null,
        currency: employee.currency,
        grossPay: employee.grossPay,
        paye: employee.paye,
        nisEmployee: employee.nisEmployee,
        healthSurcharge: employee.healthSurcharge,
        netPay: employee.netPay,
        bankName: allocation.bankName,
        branchName: allocation.branchName?.trim() || null,
        accountNumber: allocation.accountNumber,
        accountName: allocation.accountName?.trim() || null,
        accountType: allocation.accountType?.trim() || null,
        splitType: allocation.splitType,
        allocationAmount: allocation.allocationAmount,
      });
    }
  }

  return rows;
}

export function summarizePayrollDisbursementRows(
  rows: readonly PayrollDisbursementRow[],
): PayrollDisbursementSummary {
  const employees = new Set(rows.map((row) => row.employeeNumber));
  let totalAllocationAmount = 0;
  const netByEmployee = new Map<string, number>();

  for (const row of rows) {
    totalAllocationAmount += row.allocationAmount;
    if (!netByEmployee.has(row.employeeNumber)) {
      netByEmployee.set(row.employeeNumber, row.netPay);
    }
  }

  let totalNetPay = 0;
  for (const net of netByEmployee.values()) {
    totalNetPay += net;
  }

  return {
    employeeCount: employees.size,
    allocationCount: rows.length,
    totalAllocationAmount: roundToCents(totalAllocationAmount),
    totalNetPay: roundToCents(totalNetPay),
  };
}

function moneyCell(value: number): string {
  return value.toFixed(2);
}

export function payrollDisbursementRowsToCsvMatrix(
  rows: readonly PayrollDisbursementRow[],
): Array<Array<string | number | null>> {
  return [
    [...PAYROLL_DISBURSEMENT_COLUMNS],
    ...rows.map((row) => [
      row.schemaVersion,
      row.runNumber,
      row.periodKey,
      row.periodEnd,
      row.paymentDate,
      row.employeeNumber,
      row.employeeName,
      row.nisNumber,
      row.birNumber,
      row.currency,
      moneyCell(row.grossPay),
      moneyCell(row.paye),
      moneyCell(row.nisEmployee),
      moneyCell(row.healthSurcharge),
      moneyCell(row.netPay),
      row.bankName,
      row.branchName,
      row.accountNumber,
      row.accountName,
      row.accountType,
      row.splitType,
      moneyCell(row.allocationAmount),
    ]),
  ];
}

export function buildPayrollDisbursementCsv(
  rows: readonly PayrollDisbursementRow[],
): string {
  return toCsv(payrollDisbursementRowsToCsvMatrix(rows));
}

/**
 * Build schema-v1 rows from payslip snapshots (fallback when payments not prepared).
 */
export function buildPayrollDisbursementRowsFromPayslips(input: {
  run: PayrollDisbursementRunMeta;
  rows: Array<{
    employeeNumber: string;
    employeeName: string;
    nisNumber?: string | null;
    birNumber?: string | null;
    currency: string;
    grossPay: number;
    paye: number;
    nisEmployee: number;
    healthSurcharge: number;
    netPay: number;
    payslip: PayslipPreview;
  }>;
}): PayrollDisbursementRow[] {
  return buildPayrollDisbursementRows({
    run: input.run,
    employees: input.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      nisNumber: row.nisNumber ?? row.payslip.employee.nisNumber,
      birNumber: row.birNumber ?? row.payslip.employee.birNumber,
      currency: row.currency,
      grossPay: row.grossPay,
      paye: row.paye,
      nisEmployee: row.nisEmployee,
      healthSurcharge: row.healthSurcharge,
      netPay: row.netPay,
      allocations: (row.payslip.bankDistribution ?? []).map((line) => ({
        bankName: line.bankName,
        branchName: null,
        accountNumber: line.accountNumber ?? line.accountNumberMasked,
        accountName: null,
        accountType: line.accountType ?? null,
        splitType: line.kind,
        allocationAmount: line.amount,
      })),
    })),
  });
}

/**
 * The stable schema as a workbook. Headings stay on row 1 under their schema
 * names, as other programs may read this file; only the look is shared.
 */
export async function buildPayrollDisbursementXlsx(
  rows: readonly PayrollDisbursementRow[],
  options: { primaryColor?: string | null; generatedBy?: string | null } = {},
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = options.generatedBy || "Q-NXUS";
  workbook.created = new Date();
  const palette = corporatePalette(options.primaryColor ?? null);

  const moneyKeys = new Set<string>([
    "grossPay",
    "paye",
    "nisEmployee",
    "healthSurcharge",
    "netPay",
    "allocationAmount",
  ]);

  const sheet = workbook.addWorksheet("Disbursements");
  sheet.columns = PAYROLL_DISBURSEMENT_COLUMNS.map((header) => ({
    header,
    key: header,
    width:
      Math.min(
        40,
        Math.max(
          header.length * 1.15,
          moneyKeys.has(header) ? 11 : 8,
          ...rows.map((row) => String(row[header] ?? "").length),
        ),
      ) + 5,
  }));
  for (const row of rows) {
    const excelRow = sheet.addRow(row);
    for (const col of PAYROLL_DISBURSEMENT_COLUMNS) {
      if (moneyKeys.has(col)) excelRow.getCell(col).numFmt = "#,##0.00";
    }
    excelRow.getCell("accountNumber").numFmt = "@";
  }
  styleCorporatePlainSheet(sheet, {
    palette,
    columnCount: PAYROLL_DISBURSEMENT_COLUMNS.length,
    rowCount: rows.length,
    frozenColumns: 0,
    filter: true,
  });

  const summary = summarizePayrollDisbursementRows(rows);
  const summarySheet = workbook.addWorksheet("Summary");
  summarySheet.columns = [
    { header: "metric", key: "metric", width: 32 },
    { header: "value", key: "value", width: 26 },
  ];
  summarySheet.addRows([
    { metric: "schemaVersion", value: PAYROLL_DISBURSEMENT_SCHEMA_VERSION },
    { metric: "runNumber", value: rows[0]?.runNumber ?? "" },
    { metric: "periodKey", value: rows[0]?.periodKey ?? "" },
    { metric: "periodEnd", value: rows[0]?.periodEnd ?? "" },
    { metric: "paymentDate", value: rows[0]?.paymentDate ?? "" },
    { metric: "employeeCount", value: summary.employeeCount },
    { metric: "allocationCount", value: summary.allocationCount },
    { metric: "totalAllocationAmount", value: summary.totalAllocationAmount },
    { metric: "totalNetPay", value: summary.totalNetPay },
  ]);
  summarySheet.getCell("B9").numFmt = "#,##0.00";
  summarySheet.getCell("B10").numFmt = "#,##0.00";
  styleCorporatePlainSheet(summarySheet, {
    palette,
    columnCount: 2,
    rowCount: 9,
    frozenColumns: 0,
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function toIsoDateOnly(value: Date | string): string {
  return isoDate(value);
}
