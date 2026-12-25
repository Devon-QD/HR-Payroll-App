import { prisma } from "@/lib/prisma";
import { defaultMonthlyPeriodKey } from "@/src/modules/payroll/lib/pay-period";
import { splitOpenRuns, monthAfter } from "@/src/modules/payroll/lib/pay-runs-by-month";
import { formatPayslipPeriodLabel } from "@/src/modules/payroll/lib/payslip-preview";

export type NextPayRun = {
  /** "January 2027". */
  month: string;
  /** The run already open for it, or the page that starts it. */
  href: string;
  open: boolean;
};

/** The staff pay run to work on next: the open one, else the month after the last. */
export async function getNextPayRun(organizationId: string): Promise<NextPayRun> {
  const rows = await prisma.payRun.findMany({
    where: { organizationId, runKind: "REGULAR", OR: [{ payeeGroup: "EMPLOYEE" }, { payeeGroup: null }], payrollPeriod: { frequency: "MONTHLY" } },
    orderBy: { payrollPeriod: { periodEnd: "desc" } },
    // Enough to hold every open run; the latest is what decides the next month.
    take: 24,
    select: { id: true, status: true, runKind: true, payeeGroup: true, currency: true, payrollPeriod: { select: { name: true, periodKey: true } } },
  });
  const runs = rows.map(({ payrollPeriod: period, ...run }) => ({ ...run, totalGross: 0, totalNet: 0, period }));
  const thisMonth = defaultMonthlyPeriodKey();
  const open = splitOpenRuns(runs, thisMonth).now[0];
  if (open) return { month: open.period.name, href: `/payroll/runs/${open.id}`, open: true };
  const latest = runs[0]?.period.periodKey;
  const month = latest ? monthAfter(latest) : thisMonth;
  return { month: formatPayslipPeriodLabel(month) ?? month, href: `/payroll/runs/new?month=${month}`, open: false };
}
