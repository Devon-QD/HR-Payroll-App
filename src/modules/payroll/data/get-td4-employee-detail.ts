import { prisma } from "@/lib/prisma";
import { getTd4AnnualReturn, loadTd4FieldResolver, type Td4StartQuestion } from "@/src/modules/payroll/data/get-td4-annual-return";
import { getYearEndPayrollSummary } from "@/src/modules/payroll/data/get-year-end-payroll-summary";
import { fromCents, toCents } from "@/src/modules/payroll/lib/money";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import { td4SlipBreakdown, type Td4Issue, type Td4LineBreakdown, type Td4Record, type Td4SlipBreakdown } from "@/src/modules/payroll/lib/td4";

/** One posted payslip in the TD4 year, split into TD4 fields. */
export type Td4MonthRow = {
  payslipId: string;
  payRunId: string;
  runNumber: string;
  periodName: string;
  periodStart: string;
  breakdown: Td4SlipBreakdown;
};

export type Td4OpeningRow = {
  asOfDate: string;
  verified: boolean;
  grossCents: number;
  payeCents: number;
  nisCents: number;
  healthCents: number;
};

/** A TD4 figure that doesn't match the year-end payroll report for the same payslips. */
export type Td4TieOut = { label: string; td4: number; yearEnd: number };

export type Td4EmployeeDetail = {
  year: number;
  record: Td4Record;
  issues: Td4Issue[];
  startQuestion: Td4StartQuestion | null;
  months: Td4MonthRow[];
  opening: Td4OpeningRow | null;
  /** Lines left off the TD4 (e.g. expense reimbursements), grouped by name. */
  leftOut: Array<{ label: string; cents: number }>;
  /** Payslip totals compared with the year-end payroll report; empty when they agree. */
  tieOutDifferences: Td4TieOut[];
  employeeHref: string;
};

const amount = (value: { toString(): string } | null | undefined) => (value == null ? 0 : Number(value.toString()));
const groupName = (line: Td4LineBreakdown) => line.label.replace(/\s+[A-Z]{2,}-\d+$/, "");

/**
 * Everything behind one employee's TD4: each posted payslip split into TD4
 * fields, the opening balance, what was left out and a check against the
 * year-end payroll report. Same rules as the annual return; read-only.
 */
export async function getTd4EmployeeDetail(year: number, employeeId: string): Promise<Td4EmployeeDetail | null> {
  const organization = await resolvePayrollOrganization();
  const annual = await getTd4AnnualReturn(year);
  const record = annual.records.find((row) => row.employeeId === employeeId);
  if (!record) return null;

  const [{ fieldFor }, slips, opening, yearEnd] = await Promise.all([
    loadTd4FieldResolver(organization.id),
    prisma.payslip.findMany({
      where: { organizationId: organization.id, employeeId, status: "POSTED", payrollPeriod: { year } },
      orderBy: [{ payrollPeriod: { periodStart: "asc" } }, { createdAt: "asc" }],
      select: {
        id: true,
        payRunId: true,
        grossPay: true,
        allowancesTotal: true,
        payeAmount: true,
        nisEmployeeAmount: true,
        healthSurchargeAmount: true,
        snapshot: true,
        payRun: { select: { runNumber: true } },
        payrollPeriod: { select: { name: true, periodStart: true } },
      },
    }),
    prisma.employeeOpeningYtdBalance.findFirst({
      where: { organizationId: organization.id, employeeId, taxYear: year },
      select: { asOfDate: true, verified: true, grossPayYtd: true, taxableIncomeYtd: true, payeDeductedYtd: true, nisEmployeeYtd: true, healthSurchargeYtd: true },
    }),
    getYearEndPayrollSummary(year),
  ]);

  const months: Td4MonthRow[] = slips.map((slip) => {
    const parsed = parsePayslipSnapshot(slip.snapshot);
    const health = parsed?.payslip.health;
    return {
      payslipId: slip.id,
      payRunId: slip.payRunId,
      runNumber: slip.payRun.runNumber,
      periodName: slip.payrollPeriod.name,
      periodStart: slip.payrollPeriod.periodStart.toISOString().slice(0, 10),
      breakdown: td4SlipBreakdown(
        {
          grossPay: amount(slip.grossPay),
          allowancesTotal: amount(slip.allowancesTotal),
          paye: amount(slip.payeAmount),
          nisEmployee: amount(slip.nisEmployeeAmount),
          healthDeducted: amount(slip.healthSurchargeAmount),
          earnings: parsed?.payslip.earnings ?? [],
          health: health ? { tier: health.tier, weeksInPeriod: health.weeksInPeriod, periodAmount: health.periodAmount } : null,
        },
        fieldFor,
      ),
    };
  });

  const leftOutMap = new Map<string, number>();
  for (const month of months) {
    for (const line of month.breakdown.lines) {
      if (line.field !== "notReported") continue;
      const name = groupName(line);
      leftOutMap.set(name, (leftOutMap.get(name) ?? 0) + line.cents);
    }
  }

  // The year-end report sums the same posted payslips (gross includes everything paid; PAYE, NIS and Health from deduction lines).
  const sumCents = (pick: (row: Td4MonthRow) => number) => months.reduce((total, row) => total + pick(row), 0);
  const tieOutDifferences: Td4TieOut[] = [];
  const yearEndRow = yearEnd.rows.find((row) => row.employeeId === employeeId);
  if (yearEndRow) {
    const checks: Array<[string, number, number]> = [
      ["Gross pay (before leaving anything out)", sumCents((row) => row.breakdown.grossCents + row.breakdown.notReportedCents), toCents(yearEndRow.grossPay)],
      ["PAYE", sumCents((row) => row.breakdown.payeCents), toCents(yearEndRow.paye)],
      ["NIS (employee)", sumCents((row) => row.breakdown.nisCents), toCents(yearEndRow.nisEmployee)],
      ["Health Surcharge", sumCents((row) => row.breakdown.healthCents), toCents(yearEndRow.healthSurcharge)],
    ];
    for (const [label, td4, yearEndCents] of checks) {
      if (td4 !== yearEndCents) tieOutDifferences.push({ label, td4: fromCents(td4), yearEnd: fromCents(yearEndCents) });
    }
  }

  return {
    year,
    record,
    issues: annual.issues.filter((issue) => issue.employeeId === employeeId),
    startQuestion: annual.startQuestions.find((question) => question.employeeId === employeeId) ?? null,
    months,
    opening: opening
      ? {
          asOfDate: opening.asOfDate.toISOString().slice(0, 10),
          verified: opening.verified,
          grossCents: toCents(amount(opening.grossPayYtd ?? opening.taxableIncomeYtd)),
          payeCents: toCents(amount(opening.payeDeductedYtd)),
          nisCents: toCents(amount(opening.nisEmployeeYtd)),
          healthCents: toCents(amount(opening.healthSurchargeYtd)),
        }
      : null,
    leftOut: [...leftOutMap].map(([label, cents]) => ({ label, cents })).sort((a, b) => a.label.localeCompare(b.label)),
    tieOutDifferences,
    employeeHref: `/payroll/employees/${employeeId}`,
  };
}
