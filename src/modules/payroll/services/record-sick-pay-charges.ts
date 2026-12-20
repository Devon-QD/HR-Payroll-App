import type { Prisma } from "@/generated/prisma/client";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";

/**
 * After a regular pay run posts: what its payslips held back or settled for
 * each extended sick day (step 5). Once per day and run; the shares for a
 * day add up to what has been held so far.
 */
export async function recordSickPayChargesForPayRun(
  transaction: Prisma.TransactionClient,
  input: { payRunId: string; organizationId: string },
): Promise<{ recorded: number }> {
  const slips = await transaction.payslip.findMany({
    where: { payRunId: input.payRunId, status: "POSTED" },
    select: { employeeId: true, snapshot: true },
  });
  const rows: Prisma.SickPayChargeCreateManyInput[] = [];
  for (const slip of slips) {
    if (!slip.employeeId) continue;
    for (const day of parsePayslipSnapshot(slip.snapshot)?.payslip.sickPay ?? []) {
      if (typeof day?.leaveRequestId !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(String(day.date))) continue;
      rows.push({
        organizationId: input.organizationId,
        employeeId: slip.employeeId,
        leaveRequestId: day.leaveRequestId,
        day: new Date(`${day.date}T00:00:00.000Z`),
        share: day.share,
        dayValue: day.dayValue,
        payRunId: input.payRunId,
      });
    }
  }
  if (rows.length === 0) return { recorded: 0 };
  const { count } = await transaction.sickPayCharge.createMany({ data: rows, skipDuplicates: true });
  return { recorded: count };
}
