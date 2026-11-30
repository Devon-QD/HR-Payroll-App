import { Prisma } from "@/generated/prisma/client";

import type { ParsedContractLeaveYearRow } from "@/src/modules/hr/lib/parse-contract-leave-year-form";

type DbClient = Prisma.TransactionClient;

function decimalOrNull(value: number | null): Prisma.Decimal | null {
  return value == null ? null : new Prisma.Decimal(value);
}

/** Upsert leave-year rows for a contract and delete indices no longer present. */
export async function upsertContractLeaveYears(
  db: DbClient,
  contractId: string,
  rows: ParsedContractLeaveYearRow[],
): Promise<void> {
  const keptYearIndexes = rows.map((row) => row.yearIndex);

  for (const row of rows) {
    await db.employmentContractLeaveYear.upsert({
      where: {
        contractId_yearIndex: {
          contractId,
          yearIndex: row.yearIndex,
        },
      },
      create: {
        contractId,
        yearIndex: row.yearIndex,
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        vacationDays: decimalOrNull(row.vacationDays),
        personalDays: decimalOrNull(row.personalDays),
        additionalVacationDays: decimalOrNull(row.additionalVacationDays),
        sickDays: decimalOrNull(row.sickDays),
      },
      update: {
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        vacationDays: decimalOrNull(row.vacationDays),
        personalDays: decimalOrNull(row.personalDays),
        additionalVacationDays: decimalOrNull(row.additionalVacationDays),
        sickDays: decimalOrNull(row.sickDays),
      },
    });
  }

  if (keptYearIndexes.length > 0) {
    await db.employmentContractLeaveYear.deleteMany({
      where: {
        contractId,
        yearIndex: { notIn: keptYearIndexes },
      },
    });
  } else {
    await db.employmentContractLeaveYear.deleteMany({
      where: { contractId },
    });
  }
}
