import { prisma } from "@/lib/prisma";
import {
  formatSuspensionRange,
  isSuspensionCurrentOrUpcoming,
} from "@/src/modules/payroll/lib/payroll-suspension";

export type PayrollSuspensionRecord = {
  id: string;
  rangeLabel: string;
  reason: string;
  /** Not ended and not yet finished — can be ended. */
  isOpen: boolean;
  createdAt: string;
  endedAt: string | null;
};

export async function getEmployeePayrollSuspensions(
  organizationId: string,
  employeeId: string,
  asOf: Date = new Date(),
): Promise<PayrollSuspensionRecord[]> {
  const rows = await prisma.payrollSuspension.findMany({
    where: { organizationId, employeeId },
    orderBy: [{ startsOn: "desc" }, { createdAt: "desc" }],
    take: 50,
  });
  return rows.map((row) => ({
    id: row.id,
    rangeLabel: formatSuspensionRange(row),
    reason: row.reason,
    isOpen: isSuspensionCurrentOrUpcoming(row, asOf),
    createdAt: row.createdAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
  }));
}
