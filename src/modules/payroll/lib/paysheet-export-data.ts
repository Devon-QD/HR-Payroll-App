import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import type { PayRunPaysheetData } from "@/src/modules/payroll/data/get-pay-run-paysheet";
import { expandNisRowsByContractPeriods } from "@/src/modules/payroll/lib/paysheet-contract-period-rows";

export type PaysheetNisExportRow = {
  employeeNumber: string;
  employeeName: string;
  classLabel: string;
  weeksInPeriod: number;
  employeeWeekly: number;
  employerWeekly: number;
  /** Contract-period coverage label when the month is split. */
  periodLabel?: string | null;
  /** Position / job title for the contract period when split. */
  jobTitle?: string | null;
  /**
   * Which month week columns (Wk 1..N) this row fills. Index 0 = Wk 1.
   * When omitted, the sheet fills weeks 1..weeksInPeriod sequentially.
   */
  activeWeekSlots?: boolean[] | null;
};

export type PaysheetBankExportRow = {
  employeeNumber: string;
  employeeName: string;
  bankName: string;
  accountNumber: string;
  accountType: string | null;
  splitType: string;
  amount: number;
};

export type PayRunPaysheetWorkbookData = PayRunPaysheetData & {
  nisRows: PaysheetNisExportRow[];
  bankRows: PaysheetBankExportRow[];
};

function splitTypeLabel(kind: string): string {
  switch (kind) {
    case "FIXED":
      return "Fixed amount";
    case "PERCENTAGE":
      return "Percentage";
    case "REMAINDER":
      return "Remainder";
    default:
      return kind;
  }
}

/** Weekly NIS rates from a frozen payslip snapshot. */
export function extractNisWeeklyFromSnapshot(snapshot: unknown): Omit<
  PaysheetNisExportRow,
  "employeeNumber" | "employeeName" | "periodLabel" | "jobTitle"
> {
  const parsed = parsePayslipSnapshot(snapshot);
  const nis = parsed?.payslip.nis;

  if (!nis || nis.category === "EXEMPT") {
    return {
      classLabel: "—",
      weeksInPeriod: nis?.weeksInPeriod ?? 0,
      employeeWeekly: 0,
      employerWeekly: 0,
    };
  }

  if (nis.category === "CLASS_Z") {
    return {
      classLabel: "Z",
      weeksInPeriod: nis.weeksInPeriod,
      employeeWeekly: 0,
      employerWeekly: nis.classZEmployerWeekly ?? 0,
    };
  }

  return {
    classLabel: nis.classCode ?? "—",
    weeksInPeriod: nis.weeksInPeriod,
    employeeWeekly: nis.employeeWeekly ?? 0,
    employerWeekly: nis.employerWeekly ?? 0,
  };
}

/** Bank allocation lines from a frozen payslip snapshot. */
export function extractBankRowsFromSnapshot(
  snapshot: unknown,
  identity: { employeeNumber: string; employeeName: string; netPay: number },
): PaysheetBankExportRow[] {
  const parsed = parsePayslipSnapshot(snapshot);
  const paymentMethod = parsed?.payslip.period.paymentMethod ?? "";
  const distribution = parsed?.payslip.bankDistribution ?? [];

  if (distribution.length > 0) {
    return distribution
      .filter((line) => line.amount > 0)
      .map((line) => ({
        employeeNumber: identity.employeeNumber,
        employeeName: identity.employeeName,
        bankName: line.bankName,
        accountNumber: line.accountNumber?.trim() || line.accountNumberMasked,
        accountType: line.accountType?.trim() || null,
        splitType: splitTypeLabel(line.kind),
        amount: line.amount,
      }));
  }

  if (identity.netPay <= 0) {
    return [];
  }

  if (/cash/i.test(paymentMethod)) {
    return [
      {
        employeeNumber: identity.employeeNumber,
        employeeName: identity.employeeName,
        bankName: "Cash",
        accountNumber: "—",
        accountType: null,
        splitType: "Cash",
        amount: identity.netPay,
      },
    ];
  }

  return [
    {
      employeeNumber: identity.employeeNumber,
      employeeName: identity.employeeName,
      bankName: "—",
      accountNumber: "No bank on file",
      accountType: null,
      splitType: "—",
      amount: identity.netPay,
    },
  ];
}

export function buildPaysheetWorkbookData(input: {
  paysheet: PayRunPaysheetData;
  snapshots: Array<{
    employeeNumber: string;
    employeeName: string;
    netPay: number;
    snapshot: unknown;
  }>;
}): PayRunPaysheetWorkbookData {
  // NIS rows expand from snapshots (week split), not from already-expanded
  // paysheet rows — otherwise weeks would be duplicated per period.
  const includedEmployeeNumbers = new Set(
    input.paysheet.rows.map((row) => row.employeeNumber),
  );

  const nisRows: PaysheetNisExportRow[] = input.snapshots
    .filter((slip) => includedEmployeeNumbers.has(slip.employeeNumber))
    .flatMap((slip) => {
      const weekly = extractNisWeeklyFromSnapshot(slip.snapshot);
      return expandNisRowsByContractPeriods({
        employeeNumber: slip.employeeNumber,
        employeeName: slip.employeeName,
        snapshot: slip.snapshot,
        weekly,
        periodStart: input.paysheet.periodStart,
        periodEnd: input.paysheet.periodEnd,
      });
    });

  // Bank stays one disbursement per employee (full net from snapshot).
  const bankRows: PaysheetBankExportRow[] = input.snapshots
    .filter((slip) => includedEmployeeNumbers.has(slip.employeeNumber))
    .flatMap((slip) =>
      extractBankRowsFromSnapshot(slip.snapshot, {
        employeeNumber: slip.employeeNumber,
        employeeName: slip.employeeName,
        netPay: slip.netPay,
      }),
    );

  return {
    ...input.paysheet,
    nisRows,
    bankRows,
  };
}
