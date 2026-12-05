import type { PayslipPreview } from "@/src/modules/payroll/lib/payslip-preview";
import {
  buildPayrollDisbursementCsv,
  buildPayrollDisbursementRows,
  buildPayrollDisbursementRowsFromPayslips,
  type PayrollDisbursementRunMeta,
} from "@/src/modules/payroll/lib/payroll-disbursement-export";

export { toCsv } from "@/src/modules/payroll/lib/csv";

/**
 * Bank payment CSV (schema v1) from payslip snapshots.
 * Prefer prepared payment allocations via buildBankPaymentCsvFromPaymentAllocations.
 */
export function buildBankPaymentCsv(input: {
  runNumber: string;
  periodKey?: string;
  periodEnd?: string;
  paymentDate?: string;
  rows: Array<{
    employeeNumber: string;
    employeeName: string;
    nisNumber?: string | null;
    birNumber?: string | null;
    currency: string;
    grossPay?: number;
    paye?: number;
    nisEmployee?: number;
    healthSurcharge?: number;
    netPay?: number;
    payslip: PayslipPreview;
  }>;
}): string {
  const periodEnd =
    input.periodEnd ??
    input.rows[0]?.payslip.period.asOf?.slice(0, 10) ??
    "";
  const run: PayrollDisbursementRunMeta = {
    runNumber: input.runNumber,
    periodKey: input.periodKey ?? input.rows[0]?.payslip.period.label ?? "",
    periodEnd,
    paymentDate: input.paymentDate ?? periodEnd,
  };

  const rows = buildPayrollDisbursementRowsFromPayslips({
    run,
    rows: input.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      nisNumber: row.nisNumber,
      birNumber: row.birNumber,
      currency: row.currency,
      grossPay: row.grossPay ?? row.payslip.grossPay,
      paye: row.paye ?? 0,
      nisEmployee: row.nisEmployee ?? 0,
      healthSurcharge: row.healthSurcharge ?? 0,
      netPay: row.netPay ?? row.payslip.netPay,
      payslip: row.payslip,
    })),
  });

  return buildPayrollDisbursementCsv(rows);
}

/** Prefer frozen PayrollPaymentAllocation snapshots when payments are prepared. */
export function buildBankPaymentCsvFromPaymentAllocations(input: {
  runNumber: string;
  periodKey?: string;
  periodEnd?: string;
  paymentDate?: string;
  rows: Array<{
    employeeNumber: string;
    employeeName: string;
    nisNumber?: string | null;
    birNumber?: string | null;
    currencyCode: string;
    grossPay?: number;
    paye?: number;
    nisEmployee?: number;
    healthSurcharge?: number;
    netPay?: number;
    allocations: Array<{
      bankName: string;
      branchName?: string | null;
      accountNumber: string | null;
      accountName?: string | null;
      accountNumberMasked: string;
      amount: number;
      allocationKind: string;
    }>;
  }>;
}): string {
  const periodEnd = input.periodEnd ?? "";
  const run: PayrollDisbursementRunMeta = {
    runNumber: input.runNumber,
    periodKey: input.periodKey ?? "",
    periodEnd,
    paymentDate: input.paymentDate ?? periodEnd,
  };

  const rows = buildPayrollDisbursementRows({
    run,
    employees: input.rows.map((row) => ({
      employeeNumber: row.employeeNumber,
      employeeName: row.employeeName,
      nisNumber: row.nisNumber,
      birNumber: row.birNumber,
      currency: row.currencyCode,
      grossPay: row.grossPay ?? 0,
      paye: row.paye ?? 0,
      nisEmployee: row.nisEmployee ?? 0,
      healthSurcharge: row.healthSurcharge ?? 0,
      netPay: row.netPay ?? 0,
      allocations: row.allocations.map((line) => ({
        bankName: line.bankName,
        branchName: line.branchName ?? null,
        accountNumber: line.accountNumber ?? line.accountNumberMasked,
        accountName: line.accountName ?? null,
        splitType: line.allocationKind,
        allocationAmount: line.amount,
      })),
    })),
  });

  return buildPayrollDisbursementCsv(rows);
}
