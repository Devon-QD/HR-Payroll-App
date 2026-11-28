import { prisma } from "@/lib/prisma";
import { getStatutoryRemittanceReport } from "@/src/modules/payroll/data/get-statutory-remittance";
import {
  buildRemittanceLedgerViews,
  isRemittanceLedgerComplete,
  remittanceAgencyAmountsFromTotals,
  type RemittanceLedgerEntryView,
  type StatutoryRemittanceAgencyCode,
} from "@/src/modules/payroll/lib/statutory-remittance-ledger";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";

export type StatutoryRemittanceLedger = {
  periodId: string;
  periodKey: string;
  periodName: string;
  complete: boolean;
  entries: RemittanceLedgerEntryView[];
};

function decimalNumber(value: { toString(): string }): number {
  return Number(value.toString());
}

/**
 * Ensure PAYE / NIS / Health ledger rows exist for the period and refresh
 * amountDue from posted remittance totals when still DUE.
 */
export async function ensureStatutoryRemittanceLedger(input: {
  organizationId: string;
  periodId: string;
  periodKey: string;
  actorUserId?: string | null;
}): Promise<StatutoryRemittanceLedger> {
  const remittance = await getStatutoryRemittanceReport({
    periodKey: input.periodKey,
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
  });
  const amounts = remittanceAgencyAmountsFromTotals(remittance.totalsByCurrency);

  for (const amount of amounts) {
    const existing = await prisma.statutoryRemittanceLedgerEntry.findUnique({
      where: {
        organizationId_payrollPeriodId_agency: {
          organizationId: input.organizationId,
          payrollPeriodId: input.periodId,
          agency: amount.agency,
        },
      },
      select: { id: true, status: true },
    });

    if (!existing) {
      await prisma.statutoryRemittanceLedgerEntry.create({
        data: {
          organizationId: input.organizationId,
          payrollPeriodId: input.periodId,
          agency: amount.agency,
          status: "DUE",
          amountDue: amount.amountDue,
          currencyCode: amount.currencyCode,
        },
      });
      continue;
    }

    // Keep amountDue current while still due; freeze once prepared/filed.
    if (existing.status === "DUE") {
      await prisma.statutoryRemittanceLedgerEntry.update({
        where: { id: existing.id },
        data: {
          amountDue: amount.amountDue,
          currencyCode: amount.currencyCode,
        },
      });
    }
  }

  const rows = await prisma.statutoryRemittanceLedgerEntry.findMany({
    where: {
      organizationId: input.organizationId,
      payrollPeriodId: input.periodId,
    },
    orderBy: { agency: "asc" },
  });

  const entries = buildRemittanceLedgerViews(
    rows.map((row) => ({
      id: row.id,
      agency: row.agency as StatutoryRemittanceAgencyCode,
      status: row.status,
      amountDue: decimalNumber(row.amountDue),
      currencyCode: row.currencyCode,
      reference: row.reference,
      preparedAt: row.preparedAt,
      paidFiledAt: row.paidFiledAt,
      notes: row.notes,
    })),
  );

  return {
    periodId: input.periodId,
    periodKey: remittance.selectedPeriodKey,
    periodName: remittance.periodName,
    complete: isRemittanceLedgerComplete(entries),
    entries,
  };
}

export async function getStatutoryRemittanceLedger(input?: {
  periodKey?: string | null;
  actorUserId?: string | null;
  organizationId?: string | null;
}): Promise<StatutoryRemittanceLedger | null> {
  const organizationId =
    input?.organizationId ??
    (await resolvePayrollOrganization({ actorUserId: input?.actorUserId })).id;

  const remittance = await getStatutoryRemittanceReport({
    periodKey: input?.periodKey,
    organizationId,
    actorUserId: input?.actorUserId,
  });

  const period = await prisma.payrollPeriod.findFirst({
    where: {
      organizationId,
      periodKey: remittance.selectedPeriodKey,
    },
    select: { id: true, periodKey: true, name: true },
  });

  if (!period) {
    return null;
  }

  return ensureStatutoryRemittanceLedger({
    organizationId,
    periodId: period.id,
    periodKey: period.periodKey,
    actorUserId: input?.actorUserId,
  });
}

/** Compact completeness check for pay-run close checklist. */
export async function isPeriodRemittanceLedgerComplete(input: {
  periodId: string;
  periodKey: string;
  organizationId?: string;
  actorUserId?: string | null;
}): Promise<boolean> {
  let organizationId = input.organizationId;
  if (!organizationId) {
    const period = await prisma.payrollPeriod.findUnique({
      where: { id: input.periodId },
      select: { organizationId: true },
    });
    if (!period) {
      return false;
    }
    organizationId = period.organizationId;
  }

  const ledger = await ensureStatutoryRemittanceLedger({
    organizationId,
    periodId: input.periodId,
    periodKey: input.periodKey,
    actorUserId: input.actorUserId,
  });
  return ledger.complete;
}
