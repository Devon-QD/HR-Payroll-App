/**
 * A group of fictional people in every kind of pay situation, in a THROW-AWAY
 * database, for October 2026. Used only by *.db.test.ts, to prove that working
 * people out together gives each of them exactly what they get alone.
 */
import { randomUUID } from "node:crypto";

import type { prisma as Client } from "@/lib/prisma";
import { PAY_RULES_DEFAULT, PAY_RULES_SETTING_CODE } from "@/src/modules/payroll/lib/pay-rules";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const MIXED_MONTH = { periodStart: day("2026-10-01"), periodEnd: day("2026-10-31") };

/** Each situation falls on every n-th person, so they also meet in one person. */
const every = (n: number, offset: number, i: number) => i % n === offset;

export async function makeMixedPayGroup(prisma: typeof Client, count: number) {
  const code = randomUUID().slice(0, 8);
  const { id: organizationId } = await prisma.organization.create({ data: { code, name: `Mixed ${code}`, shortName: `MX ${code}` } });
  const own = { organizationId };
  await prisma.numberingSequence.create({ data: { ...own, sequenceCode: "PAY_RUN", name: "Pay run", prefix: `MX${code}-` } });
  const user = await prisma.user.create({ data: { ...own, email: `mixed-${code}@example.test`, firstName: "Mixed", lastName: "Payroll" } });
  await prisma.domainSetting.create({
    data: { ...own, settingCode: PAY_RULES_SETTING_CODE, name: "Pay rules", moduleKey: "payroll", dataType: "JSON", status: "ACTIVE", value: { versions: [{ ...PAY_RULES_DEFAULT[0]!, unpaidLeave: "WORKING_DAYS", leavePay: "AVERAGE_DAY", deductionLimit: "SHARE_OF_PAY", payeRefund: "IN_PAYROLL" }] } } as never,
  });
  await prisma.organizationHoliday.createMany({ data: [
    { ...own, holidayDate: day("2026-09-24"), name: "Republic Day", isRecurring: true },
    { ...own, holidayDate: day("2026-10-14"), name: "Test holiday", isRecurring: false },
  ] });
  const type = (values: { code: string; name: string } & Record<string, unknown>) => prisma.leaveType.create({ data: { ...own, ...values } as never });
  const unpaid = await type({ code: "NOPAY", name: "No-pay leave", isPaid: false });
  const vacation = await type({ code: "VAC", name: "Vacation", category: "VACATION", payOutAtContractEnd: true });
  const stepped = await type({ code: "STEP", name: "Long illness", paySteps: { count: "LEAVE_YEAR", steps: [{ days: 5, percent: 100 }, { days: 5, percent: 50 }], after: 0 } });
  const eachLeave = await type({ code: "MAT", name: "Maternity", paySteps: { count: "EACH_LEAVE", steps: [{ days: 10, percent: 100 }], after: 50 }, offsetsNisBenefit: true });
  const sick = await type({ code: "SICK", name: "Sick", category: "SICK" });
  const travel = await prisma.allowanceCategory.create({ data: { ...own, name: "Travelling", taxClassification: "PARTIALLY_TAXABLE", approvedExemptLimitMonthly: 1000, birApprovalReference: "BIR-1", subjectToTravellingDispensationCeiling: true } });
  const housing = await prisma.allowanceCategory.create({ data: { ...own, name: "Housing" } });
  const component = (values: object) => prisma.payrollComponentDefinition.create({ data: { ...own, ...values } as never });
  const loan = await component({ code: "LOAN", name: "Loan", kind: "DEDUCTION", category: "LOAN" });
  const pension = await component({ code: "PENSION", name: "Pension", kind: "DEDUCTION", category: "PENSION_INSTALLMENT" });
  const duty = await component({ code: "DUTY", name: "Duty allowance", kind: "EARNING", category: "RECURRING_EARNING", isTaxable: true, taxTreatment: "TAXABLE_EMPLOYMENT" });
  const month = (key: string, to: string) => prisma.payrollPeriod.create({ data: { ...own, name: key, year: 2026, month: Number(key.slice(5)), periodKey: key, periodStart: day(`${key}-01`), periodEnd: day(to) } });
  const august = await month("2026-08", "2026-08-31");
  const september = await month("2026-09", "2026-09-30");
  await month("2026-10", "2026-10-31");
  const posted = async (period: { id: string }) => (await prisma.payRun.create({ data: { ...own, payrollPeriodId: period.id, runNumber: `PR-${code}-${period.id.slice(-6)}`, status: "POSTED", payeeGroup: "EMPLOYEE" } })).id;
  const paid = [{ period: august, run: await posted(august) }, { period: september, run: await posted(september) }];

  const people: Array<{ employeeId: string; lineItems?: Array<{ lineType: "EARNING" | "DEDUCTION"; code: string; label: string; amount: number; isTaxable: boolean; notes: string | null }> }> = [];
  for (let i = 0; i < count; i += 1) {
    const pays = every(6, 4, i) ? "HOURLY" : every(9, 7, i) ? "DAILY" : "SALARIED";
    const salary = pays === "HOURLY" ? 41.37 + (i % 40) : pays === "DAILY" ? 312.55 + i : 4100.35 + i * 137.77;
    const board = every(17, 13, i);
    const leaver = every(11, 5, i);
    const { id: employeeId } = await prisma.employee.create({
      data: {
        ...own, employeeNumber: `M${i}-${code}`, firstName: `Person${i}`, lastName: "Mixed", employmentType: "PERMANENT",
        workforceCategory: board ? "BOARD" : "EMPLOYEE", dateOfBirth: day(`${every(13, 3, i) ? 1955 : 1970 + (i % 30)}-03-0${1 + (i % 9)}`),
        hireDate: day(every(10, 9, i) ? "2026-10-12" : "2024-01-01"), nisNumber: `${i}`, birNumber: `${i}`,
      },
    });
    const mine = { ...own, employeeId };
    await prisma.payrollProfile.create({ data: { employeeId, paymentMethod: every(3, 0, i) ? "BANK_TRANSFER" : "CASH", exemptFromNis: every(19, 6, i), exemptFromHealthSurcharge: every(23, 8, i), exemptFromPaye: every(29, 10, i) } });
    const contract = async (from: string, to: string | null, amount: number, current: boolean) => (await prisma.employmentContract.create({
      data: { employeeId, contractType: "FIXED_TERM", status: current ? "ACTIVE" : "EXPIRED", isCurrent: current, startDate: day(from), endDate: to ? day(to) : null, jobTitle: `Job ${i}`, baseSalary: amount, payBasis: pays, standardHoursPerDay: 8, standardHoursPerWeek: 40, overtimePaid: !every(12, 10, i) },
    })).id;
    // Two contracts in one month, a start part way, an end part way, or the whole month.
    if (every(8, 2, i)) await contract("2024-01-01", "2026-10-15", salary * 0.9, false);
    const contractId = await contract(every(8, 2, i) ? "2026-10-16" : every(10, 9, i) ? "2026-10-12" : "2025-10-21", leaver ? "2026-10-20" : null, every(31, 30, i) ? 0 : salary, true);
    if (every(7, 3, i)) {
      const startsOn = every(8, 2, i) ? "2026-10-16" : every(10, 9, i) ? "2026-10-12" : "2025-10-21";
      // One in five of these has no salary known before the rise.
      if (!every(35, 3, i)) await prisma.contractSalaryStep.create({ data: { ...mine, contractId, effectiveFrom: day(startsOn), baseSalary: salary, kind: "START" } });
      await prisma.contractSalaryStep.create({ data: { ...mine, contractId, effectiveFrom: day("2026-10-19"), baseSalary: salary + 250.5, kind: "INCREMENT" } });
    }
    if (every(4, 1, i)) await prisma.employmentContractAllowance.create({ data: { contractId, categoryId: travel.id, amount: 1350.25, isTaxable: true } });
    if (every(5, 2, i)) await prisma.employmentContractAllowance.create({ data: { contractId, categoryId: housing.id, amount: 13333.33, frequency: "ANNUAL", isTaxable: true } });

    if (!every(6, 5, i)) await prisma.employeeTaxProfile.create({ data: { ...mine, taxYear: 2026, effectiveFrom: day("2026-01-01"), taxCalculationMethod: every(2, 0, i) ? "STANDARD_CUMULATIVE" : "STANDARD_NON_CUMULATIVE", cumulativeCalculationEnabled: every(2, 0, i), personalAllowance: 90000, personalAllowanceSource: "STATUTORY_DEFAULT", td1OtherApprovedAnnual: every(4, 0, i) ? 6000 + i : null, previousEmploymentStatus: every(9, 0, i) ? "PREVIOUS_EMPLOYMENT" : "NO_PREVIOUS_EMPLOYMENT", previousEmploymentDeclared: every(9, 0, i), previousEmploymentVerified: every(9, 0, i) } });
    if (every(9, 0, i)) {
      for (const verified of [true, every(2, 0, i)]) await prisma.employeePriorEmploymentYtd.create({ data: { ...mine, taxYear: 2026, employerName: "Before Ltd", asOfDate: day("2026-05-31"), taxableIncomeYtd: 21000.55, payeDeductedYtd: 1234.56, nisEmployeeYtd: 800.1, healthSurchargeYtd: 165, verified } });
    }
    if (every(14, 1, i)) await prisma.employeeOpeningYtdBalance.create({ data: { ...mine, taxYear: 2026, asOfDate: day("2026-07-31"), taxableIncomeYtd: 30000.33, payeDeductedYtd: 900.45, nisEmployeeYtd: 700, healthSurchargeYtd: 200, verified: every(28, 1, i) } });
    if (every(15, 6, i)) await prisma.employeePayrollStatutoryOverride.create({ data: { ...mine, taxYear: 2026, periodEnd: MIXED_MONTH.periodEnd, payeAmount: 111.11 + i, nisEmployeeAmount: every(2, 0, i) ? 55.5 : null, reason: "Test", status: "APPROVED", requestedByUserId: user.id } });

    const item = (definitionId: string, amount: number, remainingBalance: number | null) => prisma.employeePayrollRecurringItem.create({ data: { ...mine, definitionId, amount, remainingBalance, startDate: day("2026-01-01") } });
    if (every(4, 3, i)) await item(loan.id, 450.45, every(8, 3, i) ? 120.05 : 9000);
    if (every(5, 1, i)) await item(pension.id, every(10, 1, i) ? 99999 : 210.1, null);
    if (every(6, 1, i)) await item(duty.id, 333.33, null);
    if (every(12, 1, i)) await prisma.employeeEarningTreatmentOverride.create({ data: { ...mine, componentDefinitionId: duty.id, taxTreatment: "PAYE_EXEMPT", reason: "Test", effectiveFrom: day("2026-01-01"), status: "APPROVED", enteredByUserId: user.id } });

    let leaves = 0;
    const leave = (leaveTypeId: string, from: string, to: string, days: number, more: object = {}) => prisma.leaveRequest.create({ data: { ...mine, contractId, leaveTypeId, requestNumber: `L-${code}-${i}-${(leaves += 1)}`, startDate: day(from), endDate: day(to), requestedQuantity: days, status: "APPROVED", ...more } });
    if (every(5, 0, i)) await leave(unpaid.id, "2026-09-21", "2026-10-06", 11);
    if (every(10, 0, i)) await leave(unpaid.id, "2026-10-12", "2026-10-15", 3);
    if (every(7, 1, i)) await leave(vacation.id, "2026-10-12", "2026-10-16", 4);
    if (every(8, 6, i)) for (const [from, to, days] of [["2026-03-02", "2026-03-05", 4], ["2026-10-05", "2026-10-13", 7]] as const) await leave(stepped.id, from, to, days);
    if (every(13, 7, i)) {
      const maternity = await leave(eachLeave.id, "2026-09-14", "2026-10-09", 19);
      await prisma.nisBenefitOffset.create({ data: { ...mine, leaveRequestId: maternity.id, amount: 420.42 } });
    }
    if (every(16, 11, i)) {
      await leave(sick.id, "2026-10-19", "2026-10-23", 5, { extendedQuantity: 3, extendedFrom: day("2026-10-21"), days: { create: [19, 20, 21, 22, 23].map((date) => ({ leaveDate: day(`2026-10-${date}`), quantity: 1, portion: date < 21 ? "ORDINARY" : "EXTENDED" })) } });
      const before = await leave(sick.id, "2026-09-07", "2026-09-08", 2, { status: "CANCELLED" });
      await prisma.sickPayCharge.create({ data: { ...mine, leaveRequestId: before.id, day: day("2026-09-07"), share: 1, dayValue: 188.88, payRunId: paid[1]!.run } });
    }
    if (leaver || every(8, 2, i)) await prisma.employeeLeaveBalance.create({ data: { employeeId, contractId, leaveTypeId: vacation.id, cycleStart: day("2025-10-21"), cycleEnd: day(leaver ? "2026-10-20" : "2027-10-20"), entitlement: 15, availableBalance: 6.5, leaveYearBasis: "CONTRACT_YEAR" } as never });
    if (every(22, 5, i)) await prisma.employeeOffboardingCase.create({ data: { ...mine, caseNumber: `X-${code}-${i}`, reasonCode: "REDUNDANCY", lastWorkingDate: day("2026-10-20"), status: "OPEN" } as never });
    if (every(12, 4, i)) await prisma.backPayDecision.create({ data: { ...mine, payrollPeriodId: september.id, outcome: "NEXT_PAYSLIP", amount: 512.34, taxableAmount: 500, note: "Rise" } });

    if (pays !== "SALARIED" && !every(24, 16, i)) {
      for (const key of ["2026-09", "2026-10"]) {
        const dates = Array.from({ length: key === "2026-09" ? 30 : 31 }, (_, index) => day(`${key}-${String(index + 1).padStart(2, "0")}`)).filter((date) => date.getUTCDay() !== 0);
        await prisma.timeSheet.create({ data: { ...mine, periodKey: key, periodStart: day(`${key}-01`), periodEnd: day(key === "2026-09" ? "2026-09-30" : "2026-10-31"), status: every(18, 16, i) ? "SUBMITTED" : "APPROVED", entries: { create: dates.map((date, index) => ({ date, hours: 7 + ((index + i) % 5) * 0.75 })) } } });
      }
    }
    if (every(3, 0, i)) {
      for (const [sortOrder, bankName] of ["First Bank", "Second Bank"].entries()) {
        const account = await prisma.employeeBankAccount.create({ data: { ...mine, bankName, accountHolderName: `Person${i} Mixed`, accountNumber: `10000${i}${sortOrder}`, accountNumberLastFour: `${1000 + i}`, isPrimary: sortOrder === 0, sortOrder } });
        await prisma.employeePayrollAllocation.create({ data: { ...mine, employeeBankAccountId: account.id, allocationType: sortOrder === 0 ? "FIXED_AMOUNT" : "REMAINDER", fixedAmount: sortOrder === 0 ? 1000.01 : null, receivesRemainder: sortOrder === 1, priority: sortOrder } as never });
      }
    }
    if (!every(10, 9, i)) {
      await prisma.payslip.createMany({ data: paid.map(({ period, run }) => ({ ...mine, payRunId: run, payrollPeriodId: period.id, status: "POSTED" as const, currency: "TTD", grossPay: salary, totalDeductions: 300.3, netPay: salary, monthlyTaxableEarnings: salary + 0.07, payeAmount: every(6, 0, i) ? 9000 : 210.13, nisEmployeeAmount: 90.09, healthSurchargeAmount: 33, baseSalary: salary, allowancesTotal: 0, employeeNumber: `M${i}`, employeeName: `Person${i}`, payFrequency: "MONTHLY", paymentMethod: "CASH", snapshot: {} })) });
    }
    people.push({
      employeeId,
      ...(every(3, 1, i)
        ? { lineItems: [
            { lineType: "EARNING", code: "BONUS", label: `Bonus ${i}`, amount: 1000.55 + i, isTaxable: every(2, 0, i), notes: null },
            { lineType: "DEDUCTION", code: "OTHER_DEDUCTION", label: "Uniform", amount: 45.67, isTaxable: false, notes: "Once" },
          ] }
        : {}),
    });
  }
  return { organizationId, userId: user.id, people };
}
