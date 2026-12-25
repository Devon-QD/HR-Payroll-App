import { prisma } from "@/lib/prisma";
import { PAY_RUN_STATUSES, isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";

export type PreviousRunTotals = {
  /** "December 2026". */
  period: string;
  gross: number;
  paye: number;
  nis: number;
  healthSurcharge: number;
  deductions: number;
  net: number;
};

/**
 * The last posted regular run before this one for the same payees, so the
 * totals can say how much each figure moved. Null for correction and
 * off-cycle runs, and when there is nothing before it.
 */
export async function getPreviousRunTotals(input: {
  organizationId: string;
  run: { runKind: string; payeeGroup: string | null; currency: string; period: { periodStart: string; frequency: string } };
}): Promise<PreviousRunTotals | null> {
  const { run, organizationId } = input;
  if (run.runKind !== "REGULAR") return null;
  // Runs from before payee groups count as the employees' run.
  const group = run.payeeGroup && run.payeeGroup !== "EMPLOYEE" ? { payeeGroup: run.payeeGroup as "BOARD" | "AGENT" | "CONTRACTOR" } : { OR: [{ payeeGroup: "EMPLOYEE" as const }, { payeeGroup: null }] };
  const previous = await prisma.payRun.findFirst({
    where: {
      organizationId,
      ...group,
      runKind: "REGULAR",
      currency: run.currency,
      status: { in: PAY_RUN_STATUSES.filter(isPayRunPosted) },
      payrollPeriod: { periodEnd: { lt: new Date(run.period.periodStart) }, frequency: run.period.frequency as "MONTHLY" },
    },
    orderBy: [{ payrollPeriod: { periodEnd: "desc" } }, { createdAt: "desc" }],
    select: { id: true, totalGross: true, totalDeductions: true, totalNet: true, payrollPeriod: { select: { name: true } } },
  });
  if (!previous) return null;
  const { _sum: sum } = await prisma.payslip.aggregate({
    where: { payRunId: previous.id, status: "POSTED" },
    _sum: { payeAmount: true, nisEmployeeAmount: true, healthSurchargeAmount: true },
  });
  return {
    period: previous.payrollPeriod.name,
    gross: Number(previous.totalGross),
    paye: Number(sum.payeAmount ?? 0),
    nis: Number(sum.nisEmployeeAmount ?? 0),
    healthSurcharge: Number(sum.healthSurchargeAmount ?? 0),
    deductions: Number(previous.totalDeductions),
    net: Number(previous.totalNet),
  };
}
