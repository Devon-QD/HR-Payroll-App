import type { Prisma } from "@/generated/prisma/client";
import { ConcurrentChangeError } from "@/src/lib/db-concurrency";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";

/**
 * After a pay run posts: back pay taxed when paid that its payslips carried
 * is now paid, once. If another run paid it first, posting stops, so the
 * same month is never paid twice.
 */
export async function recordBackPayPaidForPayRun(
  transaction: Prisma.TransactionClient,
  input: { payRunId: string; postedAt: Date },
): Promise<{ recorded: number }> {
  const slips = await transaction.payslip.findMany({
    where: { payRunId: input.payRunId, status: "POSTED" },
    select: { snapshot: true },
  });
  const ids = new Set<string>();
  for (const slip of slips) {
    for (const line of parsePayslipSnapshot(slip.snapshot)?.payslip.earnings ?? []) {
      const mark = (line as { backPay?: { decisionId?: unknown } }).backPay;
      if (typeof mark?.decisionId === "string") ids.add(mark.decisionId);
    }
  }
  if (ids.size === 0) return { recorded: 0 };
  const decisions = await transaction.backPayDecision.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, paidPayRunId: true, payrollPeriod: { select: { name: true } } },
  });
  const paidElsewhere = decisions.find((decision) => decision.paidPayRunId && decision.paidPayRunId !== input.payRunId);
  if (paidElsewhere) {
    throw new ConcurrentChangeError(`Back pay for ${paidElsewhere.payrollPeriod.name} was already paid on another run. Recalculate this run, then post it.`);
  }
  const { count } = await transaction.backPayDecision.updateMany({
    where: { id: { in: [...ids] }, paidPayRunId: null },
    data: { paidPayRunId: input.payRunId, paidAt: input.postedAt },
  });
  return { recorded: count };
}
