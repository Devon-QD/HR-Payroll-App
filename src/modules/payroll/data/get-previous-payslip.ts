import { prisma } from "@/lib/prisma";
import type { PayslipPreview } from "@/src/modules/payroll/lib/payslip-preview";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";

/**
 * The regular payslip before this one, for "What changed". Only released
 * ones, and only for a regular payslip: a correction or an extra pay is not
 * comparable with a month's pay.
 */
export async function getPreviousPayslip(payslipId: string, employeeId: string): Promise<{ periodName: string; payslip: PayslipPreview } | null> {
  const current = await prisma.payslip.findFirst({
    where: { id: payslipId, employeeId, payRun: { runKind: "REGULAR" } },
    select: { currency: true, payrollPeriod: { select: { periodStart: true } } },
  });
  if (!current) return null;
  const row = await prisma.payslip.findFirst({
    where: {
      employeeId,
      currency: current.currency,
      status: "POSTED",
      releasedAt: { not: null },
      payRun: { runKind: "REGULAR" },
      payrollPeriod: { periodEnd: { lt: current.payrollPeriod.periodStart } },
    },
    orderBy: [{ payrollPeriod: { periodEnd: "desc" } }, { createdAt: "desc" }],
    select: { snapshot: true, payrollPeriod: { select: { name: true } } },
  });
  const snapshot = row ? parsePayslipSnapshot(row.snapshot) : null;
  return row && snapshot ? { periodName: row.payrollPeriod.name, payslip: snapshot.payslip } : null;
}
