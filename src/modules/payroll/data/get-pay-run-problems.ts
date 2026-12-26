/**
 * Pay engine step 4: gathers what the problem list needs for one pay run,
 * from the run the page has already loaded, and asks buildPayRunProblems.
 * Pages, Finance home and Home use this one loader.
 */
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { listDutyOpenForPay } from "@/src/modules/hr/data/get-duty-sign-offs";
import { findLeftOutPeople } from "@/src/modules/payroll/data/get-left-out-people";
import { getPayRunDetail, type PayRunDetail } from "@/src/modules/payroll/data/get-pay-runs";
import { isHandSetPayeWarning } from "@/src/modules/payroll/lib/hand-set-paye";
import { HOURS_NOT_APPROVED } from "@/src/modules/payroll/lib/hours-pay";
import { isEndedContractReason } from "@/src/modules/payroll/lib/ended-contract-exclusion";
import type { LeftOutPerson } from "@/src/modules/payroll/lib/left-out";
import {
  DEFAULT_HOURS_PER_WEEK,
  MINIMUM_WAGE_SETTING_CODE,
  TT_MINIMUM_WAGE_DEFAULT,
  minimumWageOn,
  normalizeMinimumWageRates,
  type MinimumWageRate,
} from "@/src/modules/payroll/lib/minimum-wage";
import { DEFAULT_HOURS_PER_DAY, hourlyRateOf } from "@/src/modules/payroll/lib/pay-basis";
import { getNisClassesAsOf } from "@/src/modules/payroll/data/get-nis-classes";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { listFinalPaysToCheck } from "@/src/modules/payroll/services/final-pay";
import { payRulesOn, salariedHourlyText } from "@/src/modules/payroll/lib/pay-rules";
import { buildPayRunProblems, type NisChecks, type PayProblem } from "@/src/modules/payroll/lib/pay-problems";
import { effectivePayRunPayeeGroup } from "@/src/modules/payroll/lib/pay-run-payee-group";
import { salaryOn, toSalarySteps } from "@/src/modules/payroll/lib/payroll-period-adjustments";

type DutyForm = Awaited<ReturnType<typeof listDutyOpenForPay>>[number];

const OPEN = new Set(["DRAFT", "APPROVED"]);
/** Payment files that may still be sent or are out with the bank. */
const LIVE_FILE_STATUSES = ["GENERATED", "EXPORTED", "RELEASED"] as const;

/** The organisation's dated minimum wage, or the T&T default until one is saved. */
export async function getMinimumWageRates(organizationId: string): Promise<{ rates: MinimumWageRate[]; saved: boolean }> {
  const setting = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: MINIMUM_WAGE_SETTING_CODE } },
    select: { value: true, status: true },
  });
  if (!setting || setting.status !== "ACTIVE") return { rates: [...TT_MINIMUM_WAGE_DEFAULT], saved: false };
  const value = setting.value as { rates?: unknown } | null;
  return { rates: normalizeMinimumWageRates(value?.rates), saved: true };
}

export async function getPayRunProblems(input: {
  organizationId: string;
  run: PayRunDetail;
  /** Already loaded by the page; loaded here when absent. */
  leftOut?: LeftOutPerson[];
  dutyForms?: DutyForm[];
}): Promise<PayProblem[]> {
  const { run, organizationId } = input;
  const open = OPEN.has(run.status);
  const included = run.payslips.filter((slip) => !slip.isExcluded);
  const ids = included.map((slip) => slip.employeeId);
  const periodEnd = run.period.periodEnd.slice(0, 10);

  const [leftOut, dutyForms, minimumWage, bankChanges, checks, finalPays] = await Promise.all([
    input.leftOut ??
      (open && run.runKind === "REGULAR"
        ? findLeftOutPeople({
            organizationId,
            payeeGroup: effectivePayRunPayeeGroup(run.payeeGroup),
            periodStart: new Date(run.period.periodStart),
            periodEnd: new Date(run.period.periodEnd),
            onRun: run.payslips.map((slip) => slip.employeeId),
          })
        : Promise.resolve([])),
    input.dutyForms ?? (open ? listDutyOpenForPay(organizationId, { employeeIds: ids, periodEnd }) : Promise.resolve([])),
    open ? belowMinimumWage(organizationId, ids, periodEnd) : Promise.resolve([]),
    bankChangedAfterFile(organizationId, run.id),
    open ? payslipChecks(run.id, ids, run.period) : Promise.resolve(undefined),
    open ? listFinalPaysToCheck(run.id) : Promise.resolve([]),
  ]);

  const nameById = new Map(included.map((slip) => [slip.employeeId, slip.employeeName]));
  return buildPayRunProblems({
    runId: run.id,
    periodKey: run.period.periodStart.slice(0, 7),
    people: open
      ? included.map((slip) => ({
          employeeId: slip.employeeId,
          name: slip.employeeName,
          blocking: slip.payrollBlockingIssues,
          warnings: slip.payrollWarnings,
        }))
      : [],
    variance: open ? run.varianceFlags : [],
    leftOut: [
      ...leftOut,
      // On the run but left out because their contract ended.
      ...run.payslips
        .filter((slip) => open && slip.isExcluded && (isEndedContractReason(slip.exclusionReason) || HOURS_NOT_APPROVED.test(slip.exclusionReason ?? "")))
        .map((slip) => ({ employeeId: slip.employeeId, name: slip.employeeName, reason: slip.exclusionReason ?? "contract ended" })),
    ],
    dutyOpen: dutyForms.map((form) => ({
      employeeId: form.employeeId,
      name: form.name,
      expectedOn: formatDisplayDate(form.expectedOn),
      returning: form.returning,
    })),
    minimumWage: minimumWage.map((row) => ({ ...row, name: nameById.get(row.employeeId) ?? "" })),
    bankChanges,
    nis: checks?.nis,
    handSetPaye: checks?.handSetPaye,
    finalPays,
  });
}

type NisSnapshot = { payslip?: { warnings?: unknown; nis?: { category?: string; belowMinimum?: boolean; classCode?: string | null } | null; monthlyNisAssessableEarnings?: number; employee?: { displayName?: string } } };

/**
 * NIS checks from the payslips on an open run: earnings below the lowest
 * class (no NIS, which part-time and hourly pay can hit), and how many are
 * capped at the top class. Also PAYE typed in by hand that looks too high.
 */
async function payslipChecks(runId: string, employeeIds: readonly string[], period: PayRunDetail["period"]): Promise<{ nis: NisChecks; handSetPaye: Array<{ employeeId: string; name: string; reason: string }> }> {
  const [slips, classes] = await Promise.all([
    prisma.payslip.findMany({
      where: { payRunId: runId, employeeId: { in: [...employeeIds] }, status: { not: "EXCLUDED" } },
      select: { employeeId: true, snapshot: true },
    }),
    getNisClassesAsOf(new Date(period.periodEnd)),
  ]);
  const handSetPaye = slips.flatMap((slip) => {
    const payslip = (slip.snapshot as NisSnapshot | null)?.payslip;
    const reason = Array.isArray(payslip?.warnings) ? payslip.warnings.find((text) => typeof text === "string" && isHandSetPayeWarning(text)) : undefined;
    return reason ? [{ employeeId: slip.employeeId, name: payslip?.employee?.displayName ?? "", reason: reason as string }] : [];
  });
  const bands = classes.map((row) => ({ classCode: row.classCode, from: Number(row.monthlyMin), to: row.monthlyMax == null ? null : Number(row.monthlyMax) }));
  const lowest = [...bands].sort((a, b) => a.from - b.from)[0] ?? null;
  const top = [...bands].sort((a, b) => b.from - a.from)[0] ?? null;
  const normal = slips
    .map((slip) => ({ employeeId: slip.employeeId, payslip: (slip.snapshot as NisSnapshot | null)?.payslip }))
    .filter((slip) => slip.payslip?.nis?.category === "NORMAL");
  // No schedule at all: each payslip is refused with the reason instead.
  if (bands.length === 0) return { nis: { belowFloor: [], topClass: null }, handSetPaye };
  const belowFloor = normal
    .filter((slip) => slip.payslip?.nis?.belowMinimum && (slip.payslip.monthlyNisAssessableEarnings ?? 0) > 0)
    .map((slip) => ({
      employeeId: slip.employeeId,
      name: slip.payslip?.employee?.displayName ?? "",
      earnings: slip.payslip?.monthlyNisAssessableEarnings ?? 0,
      floor: lowest!.from,
      floorClass: lowest!.classCode,
    }));
  const atTop = top ? normal.filter((slip) => slip.payslip?.nis?.classCode === top.classCode).length : 0;
  return { handSetPaye, nis: { belowFloor, topClass: top && atTop > 0 ? { count: atTop, classCode: top.classCode, from: top.from } : null } };
}

/** Problem list for a run by id (Home, Finance home). */
export async function getPayRunProblemsById(input: { organizationId: string; payRunId: string; actorUserId?: string | null }) {
  const run = await getPayRunDetail(input.payRunId, { actorUserId: input.actorUserId ?? null, organizationId: input.organizationId });
  return run ? getPayRunProblems({ organizationId: input.organizationId, run }) : [];
}

/**
 * Staff (not Board members or contractors) whose contract salary is below
 * the minimum wage on the period's last day, at their contract hours.
 */
async function belowMinimumWage(
  organizationId: string,
  employeeIds: string[],
  periodEnd: string,
): Promise<Array<{ employeeId: string; hourly: number; minimum: number; hoursPerWeek: number; basis: "SALARIED" | "DAILY" | "HOURLY"; hoursPerDay: number; how?: string }>> {
  if (employeeIds.length === 0) return [];
  const [{ rates }, { versions }] = await Promise.all([getMinimumWageRates(organizationId), getPayRules(organizationId)]);
  const minimum = minimumWageOn(rates, periodEnd);
  if (!minimum) return [];
  const rules = payRulesOn(versions, periodEnd);
  const contracts = await prisma.employmentContract.findMany({
    where: {
      employeeId: { in: employeeIds },
      isCurrent: true,
      // People marked as not checked (an apprentice, a trainee) are left out.
      employee: { organizationId, workforceCategory: "EMPLOYEE", NOT: { payrollProfile: { minimumWageExempt: true } } },
    },
    select: {
      employeeId: true,
      baseSalary: true,
      payBasis: true,
      standardHoursPerWeek: true,
      standardHoursPerDay: true,
      salarySteps: { select: { effectiveFrom: true, baseSalary: true } },
    },
  });
  const rows: Array<{ employeeId: string; hourly: number; minimum: number; hoursPerWeek: number; basis: "SALARIED" | "DAILY" | "HOURLY"; hoursPerDay: number; how?: string }> = [];
  for (const contract of contracts) {
    const salary = salaryOn(
      { baseSalary: contract.baseSalary == null ? null : Number(contract.baseSalary.toString()), salarySteps: toSalarySteps(contract.salarySteps) },
      periodEnd,
    );
    // Unknown or zero salary is a readiness problem, already listed.
    if (salary == null || salary <= 0) continue;
    const hoursPerWeek = contract.standardHoursPerWeek ? Number(contract.standardHoursPerWeek.toString()) : DEFAULT_HOURS_PER_WEEK;
    // The rate is per month, per day or per hour (Pay engine step 5).
    const hourly =
      Math.round(
        hourlyRateOf({
          basis: contract.payBasis,
          rate: salary,
          hoursPerWeek,
          hoursPerDay: contract.standardHoursPerDay ? Number(contract.standardHoursPerDay.toString()) : null,
          rules,
          month: periodEnd,
        }) * 100,
      ) / 100;
    if (hourly < minimum.hourly) {
      rows.push({
        employeeId: contract.employeeId,
        hourly,
        minimum: minimum.hourly,
        hoursPerWeek,
        basis: contract.payBasis,
        hoursPerDay: contract.standardHoursPerDay ? Number(contract.standardHoursPerDay.toString()) : DEFAULT_HOURS_PER_DAY,
        how: rules.salariedHourly === "WEEKLY_HOURS" ? undefined : `${salariedHourlyText(rules)}, ${hoursPerWeek} hours a week`,
      });
    }
  }
  return rows;
}

/**
 * People in a live payment file for the run whose bank details changed
 * after the file was made: the account in the file was edited, archived or
 * switched off, or they added another account since.
 */
async function bankChangedAfterFile(
  organizationId: string,
  payRunId: string,
): Promise<Array<{ employeeId: string; name: string; changedOn: string; fileMadeOn: string; batchNumber: string }>> {
  const batches = await prisma.achPaymentBatch.findMany({
    where: { organizationId, payRunId, status: { in: [...LIVE_FILE_STATUSES] }, generatedAt: { not: null } },
    select: {
      batchNumber: true,
      generatedAt: true,
      details: {
        where: { excludedFromExport: false },
        select: {
          employeeName: true,
          payrollPaymentAllocation: {
            select: { employeeBankAccountId: true, payrollPayment: { select: { employeeId: true } } },
          },
        },
      },
    },
  });
  const found = new Map<string, { employeeId: string; name: string; changedOn: string; fileMadeOn: string; batchNumber: string }>();
  for (const batch of batches) {
    const madeAt = batch.generatedAt!;
    const employeeIds = [...new Set(batch.details.map((detail) => detail.payrollPaymentAllocation.payrollPayment.employeeId))];
    if (employeeIds.length === 0) continue;
    const accounts = await prisma.employeeBankAccount.findMany({
      where: {
        employeeId: { in: employeeIds },
        OR: [{ updatedAt: { gt: madeAt } }, { createdAt: { gt: madeAt } }, { archivedAt: { gt: madeAt } }],
      },
      select: { employeeId: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
    });
    for (const account of accounts) {
      if (found.has(account.employeeId)) continue;
      const detail = batch.details.find((row) => row.payrollPaymentAllocation.payrollPayment.employeeId === account.employeeId);
      found.set(account.employeeId, {
        employeeId: account.employeeId,
        name: detail?.employeeName ?? "",
        changedOn: formatDisplayDate(account.updatedAt),
        fileMadeOn: formatDisplayDate(madeAt),
        batchNumber: batch.batchNumber,
      });
    }
  }
  return [...found.values()];
}
