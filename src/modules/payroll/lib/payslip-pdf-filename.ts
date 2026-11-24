import { safeStoredFileName } from "@/src/lib/stored-file";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export type PayslipPeriodLabelParts = {
  monthName: string;
  year: string;
  /** e.g. `November-2026` for filenames */
  monthYearSlug: string;
  /** e.g. `November 2026` for PDF titles */
  monthYearLabel: string;
};

/**
 * Resolve month + year from periodKey (`2026-11`), period name, or period end.
 */
export function resolvePayslipPeriodLabelParts(input: {
  periodKey?: string | null;
  periodName?: string | null;
  periodEnd?: Date | string | null;
}): PayslipPeriodLabelParts {
  const key = input.periodKey?.trim() ?? "";
  const keyMatch = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(key);
  if (keyMatch) {
    const year = keyMatch[1]!;
    const monthIndex = Number(keyMatch[2]) - 1;
    const monthName = MONTH_NAMES[monthIndex] ?? keyMatch[2]!;
    return {
      monthName,
      year,
      monthYearSlug: `${monthName}-${year}`,
      monthYearLabel: `${monthName} ${year}`,
    };
  }

  if (input.periodEnd) {
    const date =
      typeof input.periodEnd === "string"
        ? new Date(input.periodEnd)
        : input.periodEnd;
    if (!Number.isNaN(date.getTime())) {
      const year = String(date.getUTCFullYear());
      const monthName = MONTH_NAMES[date.getUTCMonth()] ?? "Unknown";
      return {
        monthName,
        year,
        monthYearSlug: `${monthName}-${year}`,
        monthYearLabel: `${monthName} ${year}`,
      };
    }
  }

  const name = input.periodName?.trim() || "Payslip";
  const safe = safeStoredFileName(name.replace(/\s+/g, "-"));
  return {
    monthName: name,
    year: "",
    monthYearSlug: safe,
    monthYearLabel: name,
  };
}

/** Build a ZIP entry name like `Joan_Paulson-Wilson-November-2026.pdf`. */
export function buildPayslipPdfFileName(input: {
  employeeName: string;
  periodKey?: string | null;
  periodName?: string | null;
  periodEnd?: Date | string | null;
  /** @deprecated Prefer name + month/year only; kept for uniqueness fallback. */
  employeeNumber?: string;
}): string {
  const name = safeStoredFileName(
    input.employeeName.trim().replace(/\s+/g, "_") || "employee",
  );
  const { monthYearSlug } = resolvePayslipPeriodLabelParts(input);
  return `${name}-${monthYearSlug}.pdf`;
}

/** Human title embedded in the PDF, e.g. `Joan Paulson-Wilson · November 2026`. */
export function buildPayslipPdfDocumentTitle(input: {
  employeeName: string;
  periodKey?: string | null;
  periodName?: string | null;
  periodEnd?: Date | string | null;
}): string {
  const name = input.employeeName.trim() || "Employee";
  const { monthYearLabel } = resolvePayslipPeriodLabelParts(input);
  return `${name} · ${monthYearLabel}`;
}

export function buildPayslipBatchZipFileName(runNumber: string): string {
  const safe = safeStoredFileName(runNumber.trim() || "pay-run");
  return `${safe}-payslips.zip`;
}
