import { prisma } from "@/lib/prisma";
import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";

/**
 * Current-employer opening YTD (system go-live / migration balances).
 * NOT prior-employer income — same employer, pre-Q-NXUS posted periods.
 */

export type EmployeeOpeningYtdRecord = {
  id: string;
  employeeId: string;
  taxYear: number;
  asOfDate: string;
  taxableIncomeYtd: string;
  payeDeductedYtd: string;
  nisEmployeeYtd: string | null;
  healthSurchargeYtd: string | null;
  verified: boolean;
  notes: string | null;
};

export type EmployeeOpeningYtdAmounts = {
  taxableIncomeYtd: number;
  payeDeductedYtd: number;
  nisEmployeeYtd: number;
  healthSurchargeYtd: number;
  verified: boolean;
  asOfDate: string | null;
};

function mapRow(row: {
  id: string;
  employeeId: string;
  taxYear: number;
  asOfDate: Date;
  taxableIncomeYtd: { toString(): string };
  payeDeductedYtd: { toString(): string };
  nisEmployeeYtd: { toString(): string } | null;
  healthSurchargeYtd: { toString(): string } | null;
  verified: boolean;
  notes: string | null;
}): EmployeeOpeningYtdRecord {
  return {
    id: row.id,
    employeeId: row.employeeId,
    taxYear: row.taxYear,
    asOfDate: row.asOfDate.toISOString().slice(0, 10),
    taxableIncomeYtd: row.taxableIncomeYtd.toString(),
    payeDeductedYtd: row.payeDeductedYtd.toString(),
    nisEmployeeYtd: row.nisEmployeeYtd?.toString() ?? null,
    healthSurchargeYtd: row.healthSurchargeYtd?.toString() ?? null,
    verified: row.verified,
    notes: row.notes,
  };
}

export async function getEmployeeOpeningYtd(
  employeeId: string,
  taxYear?: number,
): Promise<EmployeeOpeningYtdRecord | null> {
  const map = await getEmployeeOpeningYtdBatch([employeeId], taxYear);
  return map.get(employeeId) ?? null;
}

/** Opening YTD rows for many employees in one query, keyed by employeeId. */
export async function getEmployeeOpeningYtdBatch(
  employeeIds: string[],
  taxYear?: number,
): Promise<Map<string, EmployeeOpeningYtdRecord>> {
  const result = new Map<string, EmployeeOpeningYtdRecord>();
  if (employeeIds.length === 0) {
    return result;
  }

  const year =
    taxYear ?? taxYearFromAsOfKey(toStatutoryAsOfKey(new Date()));

  const rows = await prisma.employeeOpeningYtdBalance.findMany({
    where: {
      employeeId: { in: employeeIds },
      taxYear: year,
    },
  });

  for (const row of rows) {
    result.set(row.employeeId, mapRow(row));
  }
  return result;
}

const UNVERIFIED_OPENING_YTD_AMOUNTS: EmployeeOpeningYtdAmounts = {
  taxableIncomeYtd: 0,
  payeDeductedYtd: 0,
  nisEmployeeYtd: 0,
  healthSurchargeYtd: 0,
  verified: false,
  asOfDate: null,
};

/**
 * Verified opening amounts only — unverified balances stay out of calc.
 */
export async function getVerifiedEmployeeOpeningYtdAmounts(
  employeeId: string,
  taxYear: number,
): Promise<EmployeeOpeningYtdAmounts> {
  const map = await getVerifiedEmployeeOpeningYtdAmountsBatch(
    [employeeId],
    taxYear,
  );
  return map.get(employeeId) ?? { ...UNVERIFIED_OPENING_YTD_AMOUNTS };
}

/**
 * Batch of {@link getVerifiedEmployeeOpeningYtdAmounts}. Every requested
 * employee gets an entry (zeros when missing or unverified).
 */
export async function getVerifiedEmployeeOpeningYtdAmountsBatch(
  employeeIds: string[],
  taxYear: number,
): Promise<Map<string, EmployeeOpeningYtdAmounts>> {
  const result = new Map<string, EmployeeOpeningYtdAmounts>();
  if (employeeIds.length === 0) {
    return result;
  }

  const rows = await prisma.employeeOpeningYtdBalance.findMany({
    where: {
      employeeId: { in: employeeIds },
      taxYear,
    },
    select: {
      employeeId: true,
      asOfDate: true,
      taxableIncomeYtd: true,
      payeDeductedYtd: true,
      nisEmployeeYtd: true,
      healthSurchargeYtd: true,
      verified: true,
    },
  });
  const rowByEmployee = new Map(rows.map((row) => [row.employeeId, row]));

  for (const employeeId of employeeIds) {
    const row = rowByEmployee.get(employeeId);
    if (!row || !row.verified) {
      result.set(employeeId, { ...UNVERIFIED_OPENING_YTD_AMOUNTS });
      continue;
    }

    result.set(employeeId, {
      taxableIncomeYtd: Number(row.taxableIncomeYtd.toString()),
      payeDeductedYtd: Number(row.payeDeductedYtd.toString()),
      nisEmployeeYtd:
        row.nisEmployeeYtd != null ? Number(row.nisEmployeeYtd.toString()) : 0,
      healthSurchargeYtd:
        row.healthSurchargeYtd != null
          ? Number(row.healthSurchargeYtd.toString())
          : 0,
      verified: true,
      asOfDate: row.asOfDate.toISOString().slice(0, 10),
    });
  }
  return result;
}
