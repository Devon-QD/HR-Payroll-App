import type { Prisma } from "@/generated/prisma/client";
import { ConcurrentChangeError } from "@/src/lib/db-concurrency";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";

/**
 * After a pay run posts: the NIS benefit its payslips took off is now taken,
 * once. If another run took it off first, posting stops, so the same benefit
 * never comes off twice.
 */
export async function recordNisBenefitTakenForPayRun(
  transaction: Prisma.TransactionClient,
  input: { payRunId: string; postedAt: Date },
): Promise<{ recorded: number }> {
  const slips = await transaction.payslip.findMany({
    where: { payRunId: input.payRunId, status: "POSTED" },
    select: { snapshot: true },
  });
  const ids = new Set<string>();
  for (const slip of slips) {
    const payslip = parsePayslipSnapshot(slip.snapshot)?.payslip;
    for (const line of [...(payslip?.earnings ?? []), ...(payslip?.deductions ?? [])]) {
      const mark = (line as { nisBenefit?: { offsetId?: unknown } }).nisBenefit;
      if (typeof mark?.offsetId === "string") ids.add(mark.offsetId);
    }
  }
  if (ids.size === 0) return { recorded: 0 };
  const offsets = await transaction.nisBenefitOffset.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, paidPayRunId: true, leaveRequest: { select: { leaveType: { select: { name: true } } } } },
  });
  const takenElsewhere = offsets.find((offset) => offset.paidPayRunId && offset.paidPayRunId !== input.payRunId);
  if (takenElsewhere) {
    throw new ConcurrentChangeError(`The NIS benefit for ${takenElsewhere.leaveRequest.leaveType.name} was already taken off on another run. Recalculate this run, then post it.`);
  }
  const { count } = await transaction.nisBenefitOffset.updateMany({
    where: { id: { in: [...ids] }, paidPayRunId: null },
    data: { paidPayRunId: input.payRunId, paidAt: input.postedAt },
  });
  return { recorded: count };
}
