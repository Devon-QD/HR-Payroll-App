/**
 * Month-end statutory remittance kit framing (Trinidad & Tobago).
 *
 * Packs PAYE + NIS (EE/ER) + Health Surcharge totals with employee NIS detail
 * for BIR / NIB / Health filing prep. Does not invent US tax forms or IRS
 * due calendars — operational month framing only; officers verify current
 * BIR/NIB remittance deadlines before payment.
 */

import {
  buildMonthlyPeriodBounds,
  parseMonthlyPeriodKey,
} from "@/src/modules/payroll/lib/pay-period";
import { formatPayslipPeriodLabel } from "@/src/modules/payroll/lib/payslip-preview";

export const REMITTANCE_KIT_HREF = "/reports/payroll/remittance-kit";

export type RemittanceKitAgencyLine = {
  id: "paye" | "nis" | "health";
  agency: string;
  purpose: string;
};

/** TT filing destinations shown on the kit (not US tax centers). */
export const REMITTANCE_KIT_AGENCIES: readonly RemittanceKitAgencyLine[] = [
  {
    id: "paye",
    agency: "BIR",
    purpose: "PAYE (income tax) withheld",
  },
  {
    id: "nis",
    agency: "NIB",
    purpose: "NIS employee + employer contributions",
  },
  {
    id: "health",
    agency: "Health Surcharge",
    purpose: "Health Surcharge deducted",
  },
] as const;

export type RemittanceKitFrame = {
  periodKey: string;
  payrollMonthLabel: string;
  /** Calendar month when remittance is typically prepared (month after payroll). */
  remittanceCycleLabel: string;
  guidance: string;
};

function followingMonthKey(periodKey: string): string | null {
  const parsed = parseMonthlyPeriodKey(periodKey);
  if (!parsed) {
    return null;
  }
  const month = parsed.month === 12 ? 1 : parsed.month + 1;
  const year = parsed.month === 12 ? parsed.year + 1 : parsed.year;
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * Month framing for the kit: payroll earnings month → typical remittance cycle
 * month. Deadline day is intentionally omitted — confirm with current BIR/NIB
 * circulars.
 */
export function buildRemittanceKitFrame(periodKey: string): RemittanceKitFrame {
  const bounds = buildMonthlyPeriodBounds(periodKey);
  const payrollMonthLabel =
    bounds?.name ?? formatPayslipPeriodLabel(periodKey) ?? periodKey;
  const nextKey = followingMonthKey(periodKey);
  const remittanceCycleLabel = nextKey
    ? (formatPayslipPeriodLabel(nextKey) ?? nextKey)
    : payrollMonthLabel;

  return {
    periodKey,
    payrollMonthLabel,
    remittanceCycleLabel,
    guidance:
      "Prepare BIR (PAYE), NIB (NIS EE + ER), and Health Surcharge remittance from posted slips for this payroll month. PAYE and Health Surcharge are due by the 15th of the following month; NIS by the last day of this month, at the latest the 15th of the next (Reports → NIS monthly return for the NI 184 / NI 187).",
  };
}

export function remittanceKitHref(periodKey: string): string {
  return `${REMITTANCE_KIT_HREF}?month=${encodeURIComponent(periodKey)}`;
}
