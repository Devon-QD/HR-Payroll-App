import { prisma } from "@/lib/prisma";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { getEmployerFiling } from "@/src/modules/payroll/data/employer-filing";
import type { EmployerFilingDetails } from "@/src/modules/payroll/lib/employer-filing";
import { parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import {
  TD4_MAPPING_SETTING_CODE,
  parseTd4Mapping,
  td4FieldResolver,
  unconfirmedTd4Items,
} from "@/src/modules/payroll/lib/td4-mapping";
import {
  addTd4OpeningBalance,
  parseTd4Type,
  blocksTd4,
  centsToAmount,
  checkTd4Records,
  isValidNisNumber,
  normaliseBirNumber,
  normaliseNisNumber,
  sumTd4Payslips,
  td4NeedsPaidBeforeAnswer,
  td4PaidFromDate,
  td4Text,
  weeksEmployedInYear,
  type Td4Issue,
  type Td4PayslipInput,
  type Td4Record,
} from "@/src/modules/payroll/lib/td4";
import { td4DueDate } from "@/src/modules/payroll/lib/nis-return";
import { toCents } from "@/src/modules/payroll/lib/money";

/**
 * Someone whose hire date is before their first EdgeConnect payslip of the
 * year: did this organisation pay them in between? Pay from a previous
 * employer is never asked for.
 */
export type Td4StartQuestion = {
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  hireDate: string | null;
  firstPaidMonth: string;
  /** null until someone answers. */
  paidBeforeEdgeConnect: boolean | null;
  hasOpeningBalance: boolean;
  paidFrom: string;
};

export type Td4AnnualReturn = {
  year: number;
  dueDate: string;
  employer: EmployerFilingDetails;
  records: Td4Record[];
  issues: Td4Issue[];
  /** True when nothing blocks filing (warnings may remain). */
  ready: boolean;
  startQuestions: Td4StartQuestion[];
  unconfirmedPayItems: string[];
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

/** The TD4 field for each payslip line, from Payroll → Settings → TD4 pay items. */
export async function loadTd4FieldResolver(organizationId: string) {
  const [row, categories] = await Promise.all([
    prisma.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId, settingCode: TD4_MAPPING_SETTING_CODE } },
      select: { value: true, status: true },
    }),
    prisma.allowanceCategory.findMany({ where: { organizationId }, select: { name: true } }),
  ]);
  const mapping = parseTd4Mapping(row && row.status === "ACTIVE" ? row.value : null);
  return { mapping, fieldFor: td4FieldResolver(mapping, categories.map((category) => category.name)) };
}

const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const isoDate = (date: Date) => date.toISOString().slice(0, 10);

/**
 * TD4 records for every employee paid in the income year: POSTED payslips,
 * plus verified opening balances for pay from this employer before
 * EdgeConnect. Each TD4 covers only what this organisation paid.
 */
export async function getTd4AnnualReturn(year: number): Promise<Td4AnnualReturn> {
  const organization = await resolvePayrollOrganization();
  const [employer, slips, years, { mapping, fieldFor }, openings, answers, payDates] = await Promise.all([
    getEmployerFiling(organization.id),
    prisma.payslip.findMany({
      where: { organizationId: organization.id, status: "POSTED", payrollPeriod: { year } },
      select: {
        employeeId: true,
        payrollPeriod: { select: { periodStart: true } },
        employeeNumber: true,
        grossPay: true,
        allowancesTotal: true,
        payeAmount: true,
        nisEmployeeAmount: true,
        healthSurchargeAmount: true,
        snapshot: true,
      },
    }),
    prisma.payrollPeriod.findMany({
      where: { organizationId: organization.id, payslips: { some: { status: "POSTED" } } },
      select: { year: true },
      distinct: ["year"],
      orderBy: { year: "desc" },
    }),
    loadTd4FieldResolver(organization.id),
    prisma.employeeOpeningYtdBalance.findMany({
      where: { organizationId: organization.id, taxYear: year },
      select: { employeeId: true, asOfDate: true, verified: true, grossPayYtd: true, taxableIncomeYtd: true, payeDeductedYtd: true, nisEmployeeYtd: true, healthSurchargeYtd: true },
    }),
    prisma.td4EmployeeYear.findMany({
      where: { organizationId: organization.id, incomeYear: year },
      select: { employeeId: true, paidBeforeEdgeConnect: true, certificateType: true },
    }),
    // Pay dates of this year's runs (bank file effective dates), to catch pay that lands in another year.
    prisma.achPaymentBatch.findMany({
      where: { organizationId: organization.id, status: { not: "CANCELLED" }, effectivePaymentDate: { not: null }, payRun: { payrollPeriod: { year } } },
      select: { effectivePaymentDate: true },
    }),
  ]);

  const openingByEmployee = new Map(openings.map((opening) => [opening.employeeId, opening]));
  const answerByEmployee = new Map(answers.map((answer) => [answer.employeeId, answer.paidBeforeEdgeConnect]));
  const typeByEmployee = new Map(answers.map((answer) => [answer.employeeId, parseTd4Type(answer.certificateType)]));
  const firstPeriodStart = new Map<string, Date>();
  const earningNames = new Set<string>();

  const byEmployee = new Map<string, { employeeNumber: string; slips: Td4PayslipInput[] }>();
  for (const slip of slips) {
    const parsed = parsePayslipSnapshot(slip.snapshot);
    const start = slip.payrollPeriod.periodStart;
    const seen = firstPeriodStart.get(slip.employeeId);
    if (!seen || start < seen) firstPeriodStart.set(slip.employeeId, start);
    for (const line of parsed?.payslip.earnings ?? []) earningNames.add(line.label);
    const entry = byEmployee.get(slip.employeeId) ?? { employeeNumber: slip.employeeNumber, slips: [] };
    entry.slips.push({
      grossPay: toNumber(slip.grossPay),
      allowancesTotal: toNumber(slip.allowancesTotal),
      paye: toNumber(slip.payeAmount),
      nisEmployee: toNumber(slip.nisEmployeeAmount),
      healthDeducted: toNumber(slip.healthSurchargeAmount),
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
  const startQuestions: Td4StartQuestion[] = [];
  const extraIssues: Td4Issue[] = [];
  const records: Td4Record[] = employees
    .map((employee) => {
      const entry = byEmployee.get(employee.id)!;
      const totals = sumTd4Payslips(entry.slips, fieldFor);
      const nis = normaliseNisNumber(employee.nisNumber);
      const name = td4Text(`${employee.firstName} ${employee.lastName}`);
      const who = { employeeId: employee.id, employeeName: name };
      const firstStart = firstPeriodStart.get(employee.id) ?? null;
      const opening = openingByEmployee.get(employee.id);
      const answer = answerByEmployee.get(employee.id);
      const payrollHref = `/payroll/employees/${employee.id}`;

      if (totals.healthWeeksToCheck > 0) {
        const slipsToCheck = totals.healthWeeksToCheck === 1 ? "One payslip has" : `${totals.healthWeeksToCheck} payslips have`;
        extraIssues.push({ ...who, kind: "warning", href: payrollHref, message: `${slipsToCheck} a hand-set Health Surcharge that isn't a whole number of weeks at $8.25 or $4.80. The amount is included; its weeks are left out. Check the weeks.` });
      }

      if (opening) {
        if (!opening.verified) extraIssues.push({ ...who, href: payrollHref, message: "Opening balance (pay from us before EdgeConnect) isn't marked as verified." });
        if (firstStart && opening.asOfDate >= firstStart) {
          extraIssues.push({ ...who, href: payrollHref, message: `Opening balance runs to ${isoDate(opening.asOfDate)}, which overlaps their first EdgeConnect payslip (${MONTH.format(firstStart)}); those months would be counted twice.` });
        }
        if (answer === false) extraIssues.push({ ...who, href: payrollHref, message: "Has an opening balance, but the answer says we didn't pay them before EdgeConnect. Change one of them." });
        if (opening.verified && answer !== false) {
          const grossCents = toCents(Number((opening.grossPayYtd ?? opening.taxableIncomeYtd).toString()));
          const healthOk = addTd4OpeningBalance(totals, {
            grossPayCents: grossCents,
            payeCents: toCents(Number(opening.payeDeductedYtd.toString())),
            nisCents: toCents(Number((opening.nisEmployeeYtd ?? 0).toString())),
            healthCents: toCents(Number((opening.healthSurchargeYtd ?? 0).toString())),
          });
          if (!healthOk) extraIssues.push({ ...who, kind: "warning", href: payrollHref, message: "Opening balance Health Surcharge isn't a whole number of weeks at $8.25 or $4.80; its weeks are left out. Check the amount." });
        }
      }

      const paidBefore = opening ? answer !== false : answer === true;
      const needsAnswer = td4NeedsPaidBeforeAnswer({ year, hireDate: employee.hireDate, firstPayslipPeriodStart: firstStart });
      const paidFrom = td4PaidFromDate({ year, hireDate: employee.hireDate, firstPayslipPeriodStart: firstStart, paidBeforeEdgeConnect: paidBefore });
      if (needsAnswer && firstStart) {
        startQuestions.push({
          employeeId: employee.id,
          employeeName: name,
          employeeNumber: entry.employeeNumber,
          hireDate: employee.hireDate ? isoDate(employee.hireDate) : null,
          firstPaidMonth: MONTH.format(firstStart),
          paidBeforeEdgeConnect: answer ?? null,
          hasOpeningBalance: Boolean(opening),
          paidFrom: isoDate(paidFrom),
        });
        if (answer === true && !opening) {
          extraIssues.push({ ...who, href: payrollHref, message: `We paid them before ${MONTH.format(firstStart)}: enter that pay as an opening balance (gross, PAYE, NIS, Health Surcharge) on their payroll page.` });
        }
      }
      return {
        employeeId: employee.id,
        employeeNumber: entry.employeeNumber,
        incomeYear: year,
        employerBirNumber,
        employerPayeNumber,
        employeeBirNumber: normaliseBirNumber(employee.birNumber),
        employeeName: name,
        employeeAddress: td4Text(employee.address ?? ""),
        employeeNisNumber: isValidNisNumber(nis) ? nis : "",
        totalDeductions: null,
        weeksEmployed: weeksEmployedInYear(year, paidFrom, employee.terminationDate),
        remuneration: centsToAmount(totals.remunerationCents),
        commission: totals.commissionCents ? centsToAmount(totals.commissionCents) : null,
        allowanceIt76: totals.allowanceIt76Cents ? centsToAmount(totals.allowanceIt76Cents) : null,
        travelAllowance: centsToAmount(totals.travelCents),
        otherAllowance: centsToAmount(totals.otherAllowanceCents),
        previousIncome: totals.previousIncomeCents ? centsToAmount(totals.previousIncomeCents) : null,
        savingsPlan: null,
        grossEarnings: centsToAmount(totals.grossEarningsCents),
        employerContributions: null,
        travelDispensation:
          totals.travelDispensationCents > 0
            ? centsToAmount(totals.travelDispensationCents)
            : null,
        employeeContributions: null,
        nisDeducted: centsToAmount(totals.nisCents),
        incomeTax: centsToAmount(totals.payeCents),
        healthSurchargeWeeks: Math.min(52, totals.healthWeeksHigher + totals.healthWeeksLower),
        healthSurchargeWeeksHigher: Math.min(52, totals.healthWeeksHigher),
        healthSurchargeWeeksLower: Math.min(52, totals.healthWeeksLower),
        healthSurchargeAmount: centsToAmount(totals.healthCents),
        td4Type: typeByEmployee.get(employee.id) ?? "Income",
        weeksFrom: isoDate(paidFrom),
      };
    })
    .sort((a, b) => a.employeeName.localeCompare(b.employeeName));

  // Keep invalid NIS numbers visible in the checks (they are blanked in the file).
  const rawNis = new Map(employees.map((employee) => [employee.id, normaliseNisNumber(employee.nisNumber)]));
  const issues = [
    ...checkTd4Records({
      employerBirNumber,
      employerPayeNumber,
      records: records.map((record) => ({ ...record, employeeNisNumber: rawNis.get(record.employeeId) ?? "" })),
    }),
    ...extraIssues,
  ];
  const unanswered = startQuestions.filter((question) => question.paidBeforeEdgeConnect === null && !question.hasOpeningBalance).length;
  if (unanswered > 0) {
    issues.push({
      employeeId: null,
      employeeName: "Start dates",
      kind: "question",
      href: "#when-we-started-paying",
      message: `${unanswered} ${unanswered === 1 ? "person was" : "people were"} hired before their first EdgeConnect payslip. Say whether we paid them before then under "When we started paying each person".`,
    });
  }
  const unconfirmedPayItems = unconfirmedTd4Items(earningNames, mapping);
  if (unconfirmedPayItems.length > 0) {
    issues.push({
      employeeId: null,
      employeeName: "Pay items",
      kind: "warning",
      href: "/payroll/settings/td4",
      message: `${unconfirmedPayItems.length} pay ${unconfirmedPayItems.length === 1 ? "item uses" : "items use"} the default TD4 field (${unconfirmedPayItems.join(", ")}). Confirm with your accountant and save.`,
    });
  }
  const otherYearPayDates = [...new Set(payDates.map((row) => row.effectivePaymentDate!).filter((date) => date.getUTCFullYear() !== year).map(isoDate))];
  if (otherYearPayDates.length > 0) {
    issues.push({
      employeeId: null,
      employeeName: "Pay dates",
      kind: "warning",
      message: `Some ${year} pay was paid on ${otherYearPayDates.join(", ")}, outside ${year}. Income is reported in the year it is paid; check with your accountant.`,
    });
  }
  startQuestions.sort((a, b) => a.employeeName.localeCompare(b.employeeName));

  const sum = (pick: (record: Td4Record) => number) => Math.round(records.reduce((total, record) => total + pick(record) * 100, 0)) / 100;
  return {
    year,
    dueDate: td4DueDate(year, payRulesOn((await getPayRules(organization.id)).versions, `${year}-12-31`).td4Due),
    employer,
    records,
    issues,
    ready: records.length > 0 && !issues.some(blocksTd4),
    startQuestions,
    unconfirmedPayItems,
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
