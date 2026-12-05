import { prisma } from "@/lib/prisma";
import { getEmployerFiling } from "@/src/modules/payroll/data/employer-filing";
import type { EmployerFilingDetails } from "@/src/modules/payroll/lib/employer-filing";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import {
  centsToAmount,
  checkTd4Records,
  isValidNisNumber,
  normaliseBirNumber,
  normaliseNisNumber,
  sumTd4Payslips,
  td4Text,
  weeksEmployedInYear,
  type Td4Issue,
  type Td4PayslipInput,
  type Td4Record,
} from "@/src/modules/payroll/lib/td4";
import { td4DueDate } from "@/src/modules/payroll/lib/nis-return";

export type Td4AnnualReturn = {
  year: number;
  dueDate: string;
  employer: EmployerFilingDetails;
  records: Td4Record[];
  issues: Td4Issue[];
  totals: {
    employees: number;
    grossEarnings: number;
    incomeTax: number;
    nisDeducted: number;
    healthSurcharge: number;
  };
  availableYears: number[];
};

function toNumber(value: { toString(): string } | null | undefined) {
  return value == null ? 0 : Number(value.toString());
}

/** TD4 records for every employee paid in the income year (POSTED payslips only). */
export async function getTd4AnnualReturn(year: number): Promise<Td4AnnualReturn> {
  const organization = await resolvePayrollOrganization();
  const [employer, slips, years] = await Promise.all([
    getEmployerFiling(organization.id),
    prisma.payslip.findMany({
      where: { organizationId: organization.id, status: "POSTED", payrollPeriod: { year } },
      select: {
        employeeId: true,
        employeeNumber: true,
        grossPay: true,
        allowancesTotal: true,
        payeAmount: true,
        nisEmployeeAmount: true,
        snapshot: true,
      },
    }),
    prisma.payrollPeriod.findMany({
      where: { organizationId: organization.id, payslips: { some: { status: "POSTED" } } },
      select: { year: true },
      distinct: ["year"],
      orderBy: { year: "desc" },
    }),
  ]);

  const byEmployee = new Map<string, { employeeNumber: string; slips: Td4PayslipInput[] }>();
  for (const slip of slips) {
    const parsed = parsePayslipSnapshot(slip.snapshot);
    const entry = byEmployee.get(slip.employeeId) ?? { employeeNumber: slip.employeeNumber, slips: [] };
    entry.slips.push({
      grossPay: toNumber(slip.grossPay),
      allowancesTotal: toNumber(slip.allowancesTotal),
      paye: toNumber(slip.payeAmount),
      nisEmployee: toNumber(slip.nisEmployeeAmount),
      earnings: parsed?.payslip.earnings ?? [],
      health: parsed?.payslip.health
        ? { tier: parsed.payslip.health.tier, weeksInPeriod: parsed.payslip.health.weeksInPeriod, periodAmount: parsed.payslip.health.periodAmount }
        : null,
    });
    byEmployee.set(slip.employeeId, entry);
  }

  // board-allowed: Board members are paid through payroll, so they get a TD4 too.
  const employees = await prisma.employee.findMany({
    where: { id: { in: [...byEmployee.keys()] }, organizationId: organization.id },
    select: { id: true, firstName: true, lastName: true, address: true, birNumber: true, nisNumber: true, hireDate: true, terminationDate: true },
  });

  const employerBirNumber = employer.birNumber;
  const employerPayeNumber = employer.payeNumber;
  const records: Td4Record[] = employees
    .map((employee) => {
      const entry = byEmployee.get(employee.id)!;
      const totals = sumTd4Payslips(entry.slips);
      const nis = normaliseNisNumber(employee.nisNumber);
      return {
        employeeId: employee.id,
        employeeNumber: entry.employeeNumber,
        incomeYear: year,
        employerBirNumber,
        employerPayeNumber,
        employeeBirNumber: normaliseBirNumber(employee.birNumber),
        employeeName: td4Text(`${employee.firstName} ${employee.lastName}`),
        employeeAddress: td4Text(employee.address ?? ""),
        employeeNisNumber: isValidNisNumber(nis) ? nis : "",
        totalDeductions: null,
        weeksEmployed: weeksEmployedInYear(year, employee.hireDate, employee.terminationDate),
        remuneration: centsToAmount(totals.remunerationCents),
        commission: null,
        allowanceIt76: null,
        travelAllowance: centsToAmount(totals.travelCents),
        otherAllowance: centsToAmount(totals.otherAllowanceCents),
        previousIncome: null,
        savingsPlan: null,
        grossEarnings: centsToAmount(totals.grossEarningsCents),
        employerContributions: null,
        travelDispensation: null,
        employeeContributions: null,
        nisDeducted: centsToAmount(totals.nisCents),
        incomeTax: centsToAmount(totals.payeCents),
        healthSurchargeWeeks: Math.min(52, totals.healthWeeksHigher + totals.healthWeeksLower),
        healthSurchargeWeeksHigher: Math.min(52, totals.healthWeeksHigher),
        healthSurchargeWeeksLower: Math.min(52, totals.healthWeeksLower),
        healthSurchargeAmount: centsToAmount(totals.healthCents),
        td4Type: "Income" as const,
      };
    })
    .sort((a, b) => a.employeeName.localeCompare(b.employeeName));

  // Keep invalid NIS numbers visible in the checks (they are blanked in the file).
  const rawNis = new Map(employees.map((employee) => [employee.id, normaliseNisNumber(employee.nisNumber)]));
  const issues = checkTd4Records({
    employerBirNumber,
    employerPayeNumber,
    records: records.map((record) => ({ ...record, employeeNisNumber: rawNis.get(record.employeeId) ?? "" })),
  });

  const sum = (pick: (record: Td4Record) => number) => Math.round(records.reduce((total, record) => total + pick(record) * 100, 0)) / 100;
  return {
    year,
    dueDate: td4DueDate(year),
    employer,
    records,
    issues,
    totals: {
      employees: records.length,
      grossEarnings: sum((record) => record.grossEarnings),
      incomeTax: sum((record) => record.incomeTax),
      nisDeducted: sum((record) => record.nisDeducted),
      healthSurcharge: sum((record) => record.healthSurchargeAmount),
    },
    availableYears: years.map((row) => row.year),
  };
}
