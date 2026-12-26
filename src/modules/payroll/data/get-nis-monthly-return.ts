import { prisma } from "@/lib/prisma";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { getEmployerFiling } from "@/src/modules/payroll/data/employer-filing";
import type { EmployerFilingDetails } from "@/src/modules/payroll/lib/employer-filing";
import {
  buildNi184Lines,
  buildNi187Summary,
  monthlyFilingDueDate,
  type Ni184Line,
  type Ni184PayslipInput,
  type Ni187Summary,
} from "@/src/modules/payroll/lib/nis-return";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { extractEmployerNisFromSnapshot } from "@/src/modules/payroll/lib/statutory-remittance";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import { todayIsoDate } from "@/src/lib/today";

export type NisReturnGroup = {
  frequency: string;
  periodStart: string;
  periodEnd: string;
  lines: Ni184Line[];
  summary: Ni187Summary;
};

export type NisMonthlyReturn = {
  periodKey: string;
  monthLabel: string;
  dueDate: string | null;
  employer: EmployerFilingDetails;
  groups: NisReturnGroup[];
  availablePeriodKeys: string[];
  invalidNisNumbers: Array<{ employeeId: string; name: string }>;
};

function toNumber(value: { toString(): string } | null | undefined) {
  return value == null ? 0 : Number(value.toString());
}


function parsePeriodKey(key: string | null | undefined) {
  const match = /^(\d{4})-(\d{2})$/.exec(key ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year, month } : null;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

async function loadSlips(organizationId: string, year: number, month: number) {
  return prisma.payslip.findMany({
    // NIBTT: a pay period belongs to the month in which it ends.
    where: {
      organizationId,
      status: "POSTED",
      payrollPeriod: { periodEnd: { gte: new Date(Date.UTC(year, month - 1, 1)), lt: new Date(Date.UTC(year, month, 1)) } },
    },
    select: {
      employeeId: true,
      employeeNumber: true,
      nisNumber: true,
      grossPay: true,
      nisEmployeeAmount: true,
      snapshot: true,
      payRun: { select: { runKind: true } },
      payrollPeriod: { select: { frequency: true, periodStart: true, periodEnd: true } },
      employee: { select: { firstName: true, lastName: true, dateOfBirth: true, hireDate: true, terminationDate: true } },
    },
  });
}

/** NI 184 lines and NI 187 summary for one calendar month, one group per pay frequency. */
export async function getNisMonthlyReturn(periodKey?: string | null): Promise<NisMonthlyReturn> {
  const organization = await resolvePayrollOrganization();
  const periods = await prisma.payrollPeriod.findMany({
    where: { organizationId: organization.id, payslips: { some: { status: "POSTED" } } },
    select: { periodEnd: true },
    orderBy: { periodEnd: "desc" },
  });
  const availablePeriodKeys = [...new Set(periods.map((p) => p.periodEnd.toISOString().slice(0, 7)))];
  const selected = parsePeriodKey(periodKey) ? periodKey! : (availablePeriodKeys[0] ?? todayIsoDate().slice(0, 7));
  const { year, month } = parsePeriodKey(selected)!;
  const previous = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };

  const [employer, slips, previousSlips, payRules] = await Promise.all([
    getEmployerFiling(organization.id),
    loadSlips(organization.id, year, month),
    loadSlips(organization.id, previous.year, previous.month),
    getPayRules(organization.id),
  ]);

  const toInputs = (rows: Awaited<ReturnType<typeof loadSlips>>) =>
    rows.map((slip): Ni184PayslipInput & { frequency: string; periodStart: Date; periodEnd: Date } => {
      const parsed = parsePayslipSnapshot(slip.snapshot);
      return {
        frequency: String(slip.payrollPeriod.frequency),
        periodStart: slip.payrollPeriod.periodStart,
        periodEnd: slip.payrollPeriod.periodEnd,
        employeeId: slip.employeeId,
        employeeNumber: slip.employeeNumber,
        nisNumber: slip.nisNumber,
        firstName: slip.employee?.firstName ?? "",
        lastName: slip.employee?.lastName ?? "",
        dateOfBirth: slip.employee?.dateOfBirth ?? null,
        hireDate: slip.employee?.hireDate ?? null,
        terminationDate: slip.employee?.terminationDate ?? null,
        grossPay: toNumber(slip.grossPay),
        nis: parsed?.payslip.nis
          ? {
              classCode: parsed.payslip.nis.classCode,
              weeksInPeriod: parsed.payslip.nis.weeksInPeriod,
              employeeWeekly: parsed.payslip.nis.employeeWeekly,
              employerWeekly: parsed.payslip.nis.employerWeekly,
              employeeMonthly: parsed.payslip.nis.employeeMonthly,
              employerMonthly: parsed.payslip.nis.employerMonthly,
            }
          : null,
        employeePeriod: toNumber(slip.nisEmployeeAmount),
        isCorrection: slip.payRun.runKind === "CORRECTION",
        // Employer NIS including Class Z, the same figure the remittance kit pays.
        employerPeriod: extractEmployerNisFromSnapshot(slip.snapshot),
      };
    });

  const current = toInputs(slips);
  const prior = toInputs(previousSlips);
  const frequencies = [...new Set(current.map((slip) => slip.frequency))].sort();
  const groups: NisReturnGroup[] = frequencies.map((frequency) => {
    const inGroup = current.filter((slip) => slip.frequency === frequency);
    const start = inGroup.reduce((min, slip) => (slip.periodStart < min ? slip.periodStart : min), inGroup[0].periodStart).toISOString().slice(0, 10);
    const end = inGroup.reduce((max, slip) => (slip.periodEnd > max ? slip.periodEnd : max), inGroup[0].periodEnd).toISOString().slice(0, 10);
    const lines = buildNi184Lines({ periodStart: start, periodEnd: end, slips: inGroup });
    const priorLines = buildNi184Lines({
      periodStart: "0000-01-01",
      periodEnd: "0000-01-01",
      slips: prior.filter((slip) => slip.frequency === frequency),
    });
    const weeksInPeriod = lines.reduce((max, line) => Math.max(max, line.weeks), 0);
    return {
      frequency,
      periodStart: start,
      periodEnd: end,
      lines,
      summary: buildNi187Summary({ lines, previousPeriodCount: priorLines.length, weeksInPeriod }),
    };
  });

  const invalidNisNumbers = groups
    .flatMap((group) => group.lines)
    .filter((line) => !line.nisNumberValid)
    .map((line) => ({ employeeId: line.employeeId, name: `${line.firstName} ${line.surname}`.trim() }));

  return {
    periodKey: selected,
    monthLabel: `${MONTHS[month - 1]} ${year}`,
    dueDate: monthlyFilingDueDate(selected, payRulesOn(payRules.versions, `${selected}-01`).filingDueDay),
    employer,
    groups,
    availablePeriodKeys,
    invalidNisNumbers,
  };
}
