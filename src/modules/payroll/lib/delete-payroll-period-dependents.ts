import type { Prisma } from "@/generated/prisma/client";

type PayrollPeriodDependentsClient = Pick<
  Prisma.TransactionClient,
  "statutoryRemittanceLedgerEntry" | "payslip"
>;

/**
 * Statutory remittance ledger rows and leftover payslips Restrict deletion
 * of their PayrollPeriod. Viewing a pay run creates DUE ledger rows, so a
 * draft delete that removes the period must clear them first inside the
 * same transaction. Demo reset uses the same path.
 */
export async function deletePayrollPeriodDependents(
  client: PayrollPeriodDependentsClient,
  periodWhere: Prisma.PayrollPeriodWhereInput,
): Promise<void> {
  await client.statutoryRemittanceLedgerEntry.deleteMany({
    where: { payrollPeriod: periodWhere },
  });
  await client.payslip.deleteMany({
    where: { payrollPeriod: periodWhere },
  });
}
