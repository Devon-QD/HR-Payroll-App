import { todayIsoDate } from "@/src/lib/today";
import { PayRunStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAccountingExportSettings } from "@/src/modules/payroll/data/accounting-export";
import { buildPayrollJournals, type AccountingExportSettings, type JournalPayslipInput, type PayrollJournal } from "@/src/modules/payroll/lib/accounting-export";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import { extractEmployerNisFromSnapshot } from "@/src/modules/payroll/lib/statutory-remittance";

export type PayrollJournalRun = { id: string; runNumber: string; periodName: string };

export type PayrollJournalReport = {
  scope: { kind: "month"; periodKey: string } | { kind: "run"; runId: string; runNumber: string };
  title: string;
  journalNumber: string;
  /** YYYY-MM-DD: the last period end in scope. */
  date: string;
  narration: string;
  settings: AccountingExportSettings;
  journals: PayrollJournal[];
  payslipCount: number;
  runs: PayrollJournalRun[];
  availablePeriodKeys: string[];
  /** Posted runs that can be picked on their own. */
  availableRuns: PayrollJournalRun[];
};

function toNumber(value: { toString(): string } | null | undefined) {
  return value == null ? 0 : Number(value.toString());
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function parsePeriodKey(key: string | null | undefined) {
  const match = /^(\d{4})-(\d{2})$/.exec(key ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year, month } : null;
}

const POSTED_RUN = { in: [PayRunStatus.POSTED, PayRunStatus.RECONCILED, PayRunStatus.CLOSED] };

/**
 * Payroll journal for a month (every posted run whose period ends in it) or a
 * single posted pay run. POSTED payslips only; figures from frozen snapshots.
 */
export async function getPayrollJournal(input: { periodKey?: string | null; runId?: string | null }): Promise<PayrollJournalReport | null> {
  const organization = await resolvePayrollOrganization();
  const [settings, departments, periodRows, runRows] = await Promise.all([
    getAccountingExportSettings(organization.id),
    prisma.department.findMany({ where: { organizationId: organization.id }, select: { name: true, code: true } }),
    prisma.payrollPeriod.findMany({
      where: { organizationId: organization.id, payslips: { some: { status: "POSTED" } } },
      select: { periodEnd: true },
      orderBy: { periodEnd: "desc" },
    }),
    prisma.payRun.findMany({
      where: { organizationId: organization.id, status: POSTED_RUN },
      select: { id: true, runNumber: true, payrollPeriod: { select: { name: true, periodEnd: true } } },
      orderBy: [{ payrollPeriod: { periodEnd: "desc" } }, { runNumber: "desc" }],
      take: 120,
    }),
  ]);
  const availablePeriodKeys = [...new Set(periodRows.map((row) => row.periodEnd.toISOString().slice(0, 7)))];
  const availableRuns = runRows.map((run) => ({ id: run.id, runNumber: run.runNumber, periodName: run.payrollPeriod.name }));
  const codeByDepartment = new Map(departments.map((department) => [department.name, department.code]));

  let where;
  let scope: PayrollJournalReport["scope"];
  let title: string;
  let journalNumber: string;
  if (input.runId) {
    const run = await prisma.payRun.findFirst({
      where: { id: input.runId, organizationId: organization.id },
      select: { id: true, runNumber: true, status: true, payrollPeriod: { select: { name: true } } },
    });
    if (!run || !isPayRunPosted(run.status)) return null;
    where = { payRunId: run.id };
    scope = { kind: "run", runId: run.id, runNumber: run.runNumber };
    title = `Pay run ${run.runNumber} · ${run.payrollPeriod.name}`;
    journalNumber = run.runNumber;
  } else {
    const selected = parsePeriodKey(input.periodKey) ? input.periodKey! : (availablePeriodKeys[0] ?? new Date().toISOString().slice(0, 7));
    const { year, month } = parsePeriodKey(selected)!;
    where = { payrollPeriod: { periodEnd: { gte: new Date(Date.UTC(year, month - 1, 1)), lt: new Date(Date.UTC(year, month, 1)) } } };
    scope = { kind: "month", periodKey: selected };
    title = `${MONTHS[month - 1]} ${year}`;
    journalNumber = `${settings.journalPrefix}-${selected}`;
  }

  const slips = await prisma.payslip.findMany({
    where: { organizationId: organization.id, status: "POSTED", payRun: { status: POSTED_RUN }, ...where },
    select: {
      currency: true,
      departmentName: true,
      grossPay: true,
      netPay: true,
      totalDeductions: true,
      snapshot: true,
      payRun: { select: { id: true, runNumber: true } },
      payrollPeriod: { select: { name: true, periodEnd: true } },
    },
  });

  const inputs: JournalPayslipInput[] = slips.map((slip) => {
    const parsed = parsePayslipSnapshot(slip.snapshot);
    return {
      currency: slip.currency,
      departmentName: slip.departmentName,
      departmentCode: slip.departmentName ? (codeByDepartment.get(slip.departmentName) ?? null) : null,
      grossPay: toNumber(slip.grossPay),
      netPay: toNumber(slip.netPay),
      totalDeductions: toNumber(slip.totalDeductions),
      earnings: parsed?.payslip.earnings ?? [],
      deductions: parsed?.payslip.deductions ?? [],
      employerNis: extractEmployerNisFromSnapshot(slip.snapshot),
    };
  });

  const runs = new Map<string, PayrollJournalRun>();
  let date = "";
  for (const slip of slips) {
    runs.set(slip.payRun.id, { id: slip.payRun.id, runNumber: slip.payRun.runNumber, periodName: slip.payrollPeriod.name });
    const end = slip.payrollPeriod.periodEnd.toISOString().slice(0, 10);
    if (end > date) date = end;
  }
  if (!date) {
    date = scope.kind === "month" ? new Date(Date.UTC(Number(scope.periodKey.slice(0, 4)), Number(scope.periodKey.slice(5, 7)), 0)).toISOString().slice(0, 10) : todayIsoDate();
  }

  return {
    scope,
    title,
    journalNumber,
    date,
    narration: `Payroll ${title}`,
    settings,
    journals: buildPayrollJournals(settings, inputs),
    payslipCount: slips.length,
    runs: [...runs.values()].sort((a, b) => a.runNumber.localeCompare(b.runNumber)),
    availablePeriodKeys,
    availableRuns,
  };
}
