import type { Prisma } from "@/generated/prisma/client";

type PayRunDependentsClient = Pick<
  Prisma.TransactionClient,
  "achPaymentBatch" | "payrollLineItem" | "payrollPayment" | "payslip" | "expenseClaim" | "payRun"
>;

/**
 * Payslips, payments, line items and ACH batches Restrict deletion of their
 * PayRun so payroll history cannot be erased implicitly. Callers that
 * intentionally hard-delete pay runs (draft delete, demo reset) clear them here
 * first, inside the same transaction.
 *
 * ACH batches go first: batch details Restrict the payment allocations that
 * cascade from payments. Payment allocations and payslip children still
 * cascade from their own parents.
 */
export async function deletePayRunDependents(
  client: PayRunDependentsClient,
  payRunWhere: Prisma.PayRunWhereInput,
): Promise<void> {
  // Expense claims on the run go back to "approved, waiting for payroll" so
  // they can be added to another run (they are never deleted with it).
  const runs = await client.payRun.findMany({ where: payRunWhere, select: { id: true } });
  if (runs.length) {
    await client.expenseClaim.updateMany({
      where: { payRunId: { in: runs.map((run) => run.id) }, status: "IN_PAY_RUN" },
      data: { status: "APPROVED", payRunId: null, payrollLineItemId: null },
    });
  }
  await client.achPaymentBatch.deleteMany({ where: { payRun: payRunWhere } });
  await client.payrollLineItem.deleteMany({ where: { payRun: payRunWhere } });
  await client.payrollPayment.deleteMany({ where: { payRun: payRunWhere } });
  await client.payslip.deleteMany({ where: { payRun: payRunWhere } });
}
