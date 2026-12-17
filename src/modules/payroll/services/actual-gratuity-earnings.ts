import { prisma } from "@/lib/prisma";
import { roundMoney } from "@/src/modules/payroll/lib/calculate-gratuity";
import { unpaidLeaveOn } from "@/src/modules/payroll/lib/gratuity-unpaid-leave";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";

export type ActualEligibleEarningsResult = {
  amount: number;
  payslipCount: number;
  /** REGULAR posted slips used (excludes pure gratuity OFF_CYCLE slips). */
  source: "ACTUAL_PAYROLL" | "NONE";
};

/**
 * Sum eligible gross earnings actually paid during the contract term: base
 * salary, plus the allowances marked "included in gratuity" when the
 * gratuity policy counts them (read from each posted payslip's lines).
 */
export async function sumActualEligibleContractEarnings(input: {
  employeeId: string;
  contractStart: Date;
  contractEnd: Date;
  /** Gratuity policy: count the included allowances too. */
  includeAllowances?: boolean;
  /** Names of the contract's allowances marked "included in gratuity". */
  gratuityIncludedAllowanceNames?: string[];
  /** @deprecated Ignored. */
  totalAllowanceNames?: string[];
  /** Gratuity policy: unpaid leave (and leave at reduced pay) lowers the earnings counted. */
  unpaidLeaveReducesBase?: boolean;
}): Promise<ActualEligibleEarningsResult> {
  const slips = await prisma.payslip.findMany({
    where: {
      employeeId: input.employeeId,
      status: "POSTED",
      payrollPeriod: {
        periodEnd: { gte: input.contractStart },
        periodStart: { lte: input.contractEnd },
      },
      payRun: {
        OR: [{ runKind: "REGULAR" }, { runKind: "OFF_CYCLE" }],
      },
    },
    select: {
      id: true,
      baseSalary: true,
      snapshot: input.includeAllowances === true || input.unpaidLeaveReducesBase === true,
      lineItems: {
        select: { code: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  let total = 0;
  let used = 0;
  const included = new Set(input.gratuityIncludedAllowanceNames ?? []);

  for (const slip of slips) {
    const hasGratuityLine = slip.lineItems.some(
      (line) => line.code === "GRATUITY" || line.code === "GRATUITY_TAX",
    );
    const base = Number(slip.baseSalary.toString());
    // Skip gratuity-only off-cycle slips (zero/near-zero base + gratuity lines).
    if (hasGratuityLine && base < 0.01) {
      continue;
    }

    total += base;
    used += 1;
    if (input.unpaidLeaveReducesBase) total -= unpaidLeaveOn(slip.snapshot);
    if (input.includeAllowances && included.size > 0) {
      const earnings = parsePayslipSnapshot(slip.snapshot)?.payslip.earnings ?? [];
      for (const line of earnings) {
        if (included.has(line.label)) total += line.amount;
      }
    }
  }

  return {
    amount: roundMoney(total),
    payslipCount: used,
    source: used > 0 ? "ACTUAL_PAYROLL" : "NONE",
  };
}
