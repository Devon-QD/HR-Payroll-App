/**
 * Period × agency statutory remittance ledger (Trinidad & Tobago).
 *
 * Tracks BIR (PAYE), NIB (NIS EE+ER), and Health Surcharge through
 * due → prepared → paid/filed with reference + date. Drives the pay-run
 * close checklist "Remit" step — not merely PayRunStatus.CLOSED.
 */

import { REMITTANCE_KIT_AGENCIES } from "@/src/modules/payroll/lib/statutory-remittance-kit";
import type { StatutoryRemittanceTotals } from "@/src/modules/payroll/lib/statutory-remittance";
import { roundToCents, sumMoney } from "@/src/modules/payroll/lib/money";

export const STATUTORY_REMITTANCE_AGENCIES = ["PAYE", "NIS", "HEALTH"] as const;

export type StatutoryRemittanceAgencyCode =
  (typeof STATUTORY_REMITTANCE_AGENCIES)[number];

export const STATUTORY_REMITTANCE_LEDGER_STATUSES = [
  "DUE",
  "PREPARED",
  "PAID_FILED",
] as const;

export type StatutoryRemittanceLedgerStatusCode =
  (typeof STATUTORY_REMITTANCE_LEDGER_STATUSES)[number];

export type RemittanceLedgerAgencyMeta = {
  agency: StatutoryRemittanceAgencyCode;
  kitId: "paye" | "nis" | "health";
  filingBody: string;
  purpose: string;
};

/** Map ledger agencies to remittance-kit framing (BIR / NIB / Health). */
export const REMITTANCE_LEDGER_AGENCY_META: readonly RemittanceLedgerAgencyMeta[] =
  STATUTORY_REMITTANCE_AGENCIES.map((agency) => {
    const kit = REMITTANCE_KIT_AGENCIES.find(
      (line) => line.id === agency.toLowerCase(),
    );
    return {
      agency,
      kitId: (kit?.id ?? agency.toLowerCase()) as "paye" | "nis" | "health",
      filingBody: kit?.agency ?? agency,
      purpose: kit?.purpose ?? agency,
    };
  });

export type RemittanceLedgerEntryView = {
  id: string | null;
  agency: StatutoryRemittanceAgencyCode;
  status: StatutoryRemittanceLedgerStatusCode;
  amountDue: number;
  currencyCode: string;
  reference: string | null;
  preparedAt: string | null;
  paidFiledAt: string | null;
  notes: string | null;
  filingBody: string;
  purpose: string;
};

export type RemittanceAgencyAmount = {
  agency: StatutoryRemittanceAgencyCode;
  amountDue: number;
  currencyCode: string;
};

/** Amount due per agency from remittance totals (NIS = EE + ER). */
export function remittanceAgencyAmountsFromTotals(
  totals: StatutoryRemittanceTotals[],
): RemittanceAgencyAmount[] {
  if (totals.length === 0) {
    return STATUTORY_REMITTANCE_AGENCIES.map((agency) => ({
      agency,
      amountDue: 0,
      currencyCode: "TTD",
    }));
  }

  // Primary currency is the first totals row (mixed-currency periods are rare).
  const primary = totals[0]!;
  const rest = totals.slice(1);
  const currencyCode = primary.currency || "TTD";

  let paye = primary.paye;
  let nis = sumMoney(primary.nisEmployee, primary.nisEmployer);
  let health = primary.health;
  for (const row of rest) {
    paye = sumMoney(paye, row.paye);
    nis = sumMoney(nis, row.nisEmployee, row.nisEmployer);
    health = sumMoney(health, row.health);
  }

  return [
    { agency: "PAYE", amountDue: roundToCents(paye), currencyCode },
    { agency: "NIS", amountDue: roundToCents(nis), currencyCode },
    { agency: "HEALTH", amountDue: roundToCents(health), currencyCode },
  ];
}

export function remittanceLedgerStatusLabel(
  status: StatutoryRemittanceLedgerStatusCode | string,
): string {
  switch (status) {
    case "DUE":
      return "Due";
    case "PREPARED":
      return "Prepared";
    case "PAID_FILED":
      return "Paid / filed";
    default:
      return status;
  }
}

/** Zero-due agencies count as complete without a filing reference. */
export function isRemittanceAgencySatisfied(entry: {
  status: string;
  amountDue: number;
}): boolean {
  if (entry.amountDue <= 0) {
    return true;
  }
  return entry.status === "PAID_FILED";
}

/**
 * Remit checklist step is complete when every agency for the period is
 * paid/filed (or has nothing due).
 */
export function isRemittanceLedgerComplete(
  entries: Array<{ status: string; amountDue: number }>,
): boolean {
  if (entries.length === 0) {
    return false;
  }
  return entries.every(isRemittanceAgencySatisfied);
}

export function canMarkRemittancePrepared(status: string): boolean {
  return status === "DUE";
}

export function canMarkRemittancePaidFiled(status: string): boolean {
  return status === "DUE" || status === "PREPARED";
}

/** A paid/filed remittance can have its reference or date corrected, or be undone. */
export function canCorrectRemittancePaidFiled(status: string): boolean {
  return status === "PAID_FILED";
}

export function buildRemittanceLedgerViews(
  entries: Array<{
    id: string;
    agency: StatutoryRemittanceAgencyCode | string;
    status: StatutoryRemittanceLedgerStatusCode | string;
    amountDue: number;
    currencyCode: string;
    reference: string | null;
    preparedAt: Date | string | null;
    paidFiledAt: Date | string | null;
    notes: string | null;
  }>,
): RemittanceLedgerEntryView[] {
  const byAgency = new Map(
    entries.map((entry) => [entry.agency as StatutoryRemittanceAgencyCode, entry]),
  );

  return REMITTANCE_LEDGER_AGENCY_META.map((meta) => {
    const entry = byAgency.get(meta.agency);
    return {
      id: entry?.id ?? null,
      agency: meta.agency,
      status: (entry?.status as StatutoryRemittanceLedgerStatusCode) ?? "DUE",
      amountDue: entry?.amountDue ?? 0,
      currencyCode: entry?.currencyCode ?? "TTD",
      reference: entry?.reference ?? null,
      preparedAt: entry?.preparedAt
        ? typeof entry.preparedAt === "string"
          ? entry.preparedAt
          : entry.preparedAt.toISOString()
        : null,
      paidFiledAt: entry?.paidFiledAt
        ? typeof entry.paidFiledAt === "string"
          ? entry.paidFiledAt
          : entry.paidFiledAt.toISOString()
        : null,
      notes: entry?.notes ?? null,
      filingBody: meta.filingBody,
      purpose: meta.purpose,
    };
  });
}
