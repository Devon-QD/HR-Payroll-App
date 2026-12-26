/**
 * Works out a contract's gratuity and saves it, for the Gratuity page and for
 * final pay alike: one calculation, one saved record.
 */
import { ConcurrentChangeError } from "@/src/lib/db-concurrency";
import { recalculateBlocker } from "@/src/modules/payroll/lib/gratuity-undo";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  getGratuityFallbackPolicyInput,
  getGratuityPolicyAsOf,
  toGratuityPolicyInput,
} from "@/src/modules/payroll/data/get-gratuity-policy";
import { buildEmployeePayRunSnapshot } from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import { roundMoney } from "@/src/modules/payroll/lib/calculate-gratuity";
import { EARLY_EXIT_LABELS, gratuityEnd, type EarlyExitGratuity } from "@/src/modules/payroll/lib/gratuity-early-exit";
import { unpaidLeaveOn } from "@/src/modules/payroll/lib/gratuity-unpaid-leave";
import { buildMonthlyPeriodBounds } from "@/src/modules/payroll/lib/pay-period";
import { sumActualEligibleContractEarnings } from "@/src/modules/payroll/services/actual-gratuity-earnings";
import { computeSettlementAmounts } from "@/src/modules/payroll/services/gratuity-settlement";

/** Gratuity could not be worked out, with the reason to show. */
export class GratuityNotWorkedOut extends Error {}

function moneyDecimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value.toFixed(2));
}

function startOfUtcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

export async function loadContractForSettlement(contractId: string) {
  return prisma.employmentContract.findUnique({
    where: { id: contractId },
    select: {
      id: true,
      employeeId: true,
      startDate: true,
      endDate: true,
      terminationDate: true,
      baseSalary: true,
      currency: true,
      gratuityEligible: true,
      gratuityRate: true,
      jobTitle: true,
      employee: {
        select: {
          id: true,
          organizationId: true,
          employeeNumber: true,
          firstName: true,
          lastName: true,
          preferredName: true,
          nisNumber: true,
          birNumber: true,
          department: { select: { name: true } },
          position: { select: { title: true } },
        },
      },
      allowances: {
        select: {
          amount: true,
          frequency: true,
          includedInGratuity: true,
          category: { select: { name: true } },
        },
      },
      gratuitySettlement: {
        select: { id: true, status: true },
      },
    },
  });
}

export type SettlementContract = NonNullable<Awaited<ReturnType<typeof loadContractForSettlement>>>;

/**
 * What a leaver earns in their last month, while it is not paid yet. Gratuity
 * after the last day counts posted payslips, and the last one is usually still
 * to come: without this, those days would be left out. Only with an open exit.
 */
async function lastMonthNotPaidYet(
  contract: SettlementContract,
  lastDay: Date,
  policy: { includeAllowances?: boolean; unpaidLeaveReducesBase?: boolean },
): Promise<number> {
  const { periodStart, periodEnd } = buildMonthlyPeriodBounds(lastDay.toISOString().slice(0, 7))!;
  const [leaving, paid] = await Promise.all([
    prisma.employeeOffboardingCase.count({ where: { employeeId: contract.employeeId, status: { in: ["OPEN", "CLEARED"] } } }),
    prisma.payslip.count({
      where: {
        employeeId: contract.employeeId,
        status: "POSTED",
        baseSalary: { gt: 0 },
        payrollPeriod: { periodEnd: { gte: periodStart }, periodStart: { lte: periodEnd } },
        payRun: { runKind: { in: ["REGULAR", "OFF_CYCLE"] } },
      },
    }),
  ]);
  if (leaving === 0 || paid > 0) return 0;
  const month = await buildEmployeePayRunSnapshot(contract.employeeId, periodEnd, { periodStart, periodEnd });
  if (!month?.isReady) return 0;
  const included = new Set(contract.allowances.filter((row) => row.includedInGratuity).map((row) => row.category.name));
  const allowances = policy.includeAllowances
    ? month.snapshot.payslip.earnings.filter((line) => included.has(line.label)).reduce((sum, line) => sum + line.amount, 0)
    : 0;
  return roundMoney(month.baseSalary + allowances - (policy.unpaidLeaveReducesBase ? unpaidLeaveOn(month.snapshot) : 0));
}

/** The amounts today, nothing saved. Throws {@link GratuityNotWorkedOut} with the reason. */
export async function workOutGratuity(contract: SettlementContract, earlyExit: EarlyExitGratuity | null) {
  const baseSalary = contract.baseSalary?.toString();
  if (baseSalary === undefined) {
    throw new GratuityNotWorkedOut("This contract has no salary yet. Enter it first; gratuity is worked out from it.");
  }
  const { end: lastDay } = gratuityEnd(contract);
  const asOf = new Date();
  const policy = await getGratuityPolicyAsOf(lastDay ?? asOf);
  const policyInput = policy
    ? toGratuityPolicyInput(policy)
    : (await getGratuityFallbackPolicyInput());

  const endForActual = lastDay ?? asOf;
  const useActualBasis =
    startOfUtcDay(endForActual).getTime() <= startOfUtcDay(asOf).getTime();

  let actual:
    | Awaited<ReturnType<typeof sumActualEligibleContractEarnings>>
    | null = null;

  if (useActualBasis) {
    actual = await sumActualEligibleContractEarnings({
      employeeId: contract.employeeId,
      contractStart: contract.startDate,
      contractEnd: endForActual,
      includeAllowances: policyInput.includeAllowances,
      gratuityIncludedAllowanceNames: contract.allowances
        .filter((row) => row.includedInGratuity)
        .map((row) => row.category.name),
      totalAllowanceNames: contract.allowances.map((row) => row.category.name),
      unpaidLeaveReducesBase: policyInput.unpaidLeaveReducesBase,
    });
    const month = actual.source === "ACTUAL_PAYROLL" ? await lastMonthNotPaidYet(contract, endForActual, policyInput) : 0;
    if (month > 0) actual = { ...actual, amount: roundMoney(actual.amount + month) };
  }

  let amounts;
  try {
    amounts = computeSettlementAmounts(
      {
        startDate: contract.startDate,
        endDate: contract.endDate,
        terminationDate: contract.terminationDate,
        baseSalary,
        allowances: contract.allowances.map((row) => ({
          amount: row.amount.toString(),
          frequency: row.frequency,
          includedInGratuity: row.includedInGratuity,
        })),
        gratuityEligible: contract.gratuityEligible,
        gratuityRate: contract.gratuityRate?.toString() ?? null,
      },
      policyInput,
      {
        asOf,
        requireEndDate: true,
        earlyExit,
        actualEligibleGrossEarnings:
          actual?.source === "ACTUAL_PAYROLL" ? actual.amount : null,
        actualPayslipCount: actual?.payslipCount ?? 0,
      },
    );
  } catch (error) {
    throw new GratuityNotWorkedOut(
      error instanceof Error
        ? error.message
        : "Gratuity couldn't be worked out for this contract. Check the contract's dates and pay, then try again.",
    );
  }

  const endDate = amounts.endDateUsed;
  const today = startOfUtcDay(asOf);
  const endDay = startOfUtcDay(endDate);
  const isFuture = endDay > today;

  let status: "ESTIMATED" | "CALCULATED" | "INELIGIBLE" = isFuture
    ? "ESTIMATED"
    : "CALCULATED";

  if (amounts.ineligibleReason) {
    status = "INELIGIBLE";
  }

  const now = new Date();
  const snapshot = {
    policyId: policy?.id ?? null,
    policy: policyInput,
    contract: {
      startDate: contract.startDate.toISOString().slice(0, 10),
      endDate: endDate.toISOString().slice(0, 10),
      baseSalary,
      gratuityRate: contract.gratuityRate?.toString() ?? null,
      allowances: contract.allowances.map((row) => ({
        amount: row.amount.toString(),
        frequency: row.frequency,
        includedInGratuity: row.includedInGratuity,
        categoryName: row.category.name,
      })),
    },
    earlyExit,
    result: amounts,
    earningsBasis: amounts.earningsBasis,
    variance: {
      contractEstimateGrossEarnings: amounts.contractEstimateGrossEarnings,
      contractEstimateGrossGratuity: amounts.contractEstimateGrossGratuity,
      varianceGrossEarnings: amounts.varianceGrossEarnings,
      varianceGrossGratuity: amounts.varianceGrossGratuity,
      actualPayslipCount: amounts.actualPayslipCount,
    },
    calculatedAt: now.toISOString(),
  };

  return { asOf, now, policy, amounts, endDate, status, snapshot };
}

/** Works it out and saves it on the contract's settlement. The caller checks permission and that it isn't approved. */
export async function saveGratuitySettlement(input: {
  contract: SettlementContract;
  earlyExit: EarlyExitGratuity | null;
  organizationId: string;
  actorUserId: string;
  metadata: AuditRequestMetadata;
}) {
  const { contract, earlyExit } = input;
  const { asOf, now, policy, amounts, endDate, status, snapshot } = await workOutGratuity(contract, earlyExit);

  const settlementId = await prisma.$transaction(async (tx) => {
    // Somebody may have approved it while this was being worked out.
    const [held] = await tx.$queryRaw<{ status: string }[]>(Prisma.sql`SELECT "status"::text AS "status" FROM "payroll"."employee_gratuity_settlements" WHERE "contractId" = ${contract.id} FOR UPDATE`);
    const blocked = recalculateBlocker(held?.status ?? "");
    if (blocked) throw new ConcurrentChangeError(blocked);

    const settlement = await tx.employeeGratuitySettlement.upsert({
      where: { contractId: contract.id },
      create: {
        organizationId: input.organizationId,
        employeeId: contract.employeeId,
        contractId: contract.id,
        policyId: policy?.id ?? null,
        status,
        currency: contract.currency,
        formulaKind: amounts.formulaKind,
        ratePercent: new Prisma.Decimal(amounts.ratePercent.toFixed(4)),
        contractMonths: amounts.contractMonths,
        serviceYears: new Prisma.Decimal(amounts.serviceYears.toFixed(4)),
        monthlyEligibleEarnings: moneyDecimal(amounts.monthlyEligibleEarnings),
        eligibleGrossEarnings: moneyDecimal(amounts.estimatedGrossEarnings),
        grossAmount: moneyDecimal(amounts.estimatedGrossGratuity),
        taxAmount: moneyDecimal(amounts.estimatedTax),
        netAmount: moneyDecimal(amounts.estimatedNetGratuity),
        accruedAmount: moneyDecimal(amounts.accruedAmount),
        accrualThroughDate: startOfUtcDay(asOf),
        estimatedAt: status === "ESTIMATED" ? now : null,
        calculatedAt: status === "CALCULATED" ? now : null,
        taxRemittanceStatus:
          amounts.estimatedTax > 0 ? "PENDING" : "NOT_APPLICABLE",
        earlyExitGratuity: earlyExit,
        calculationSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      },
      update: {
        policyId: policy?.id ?? null,
        status,
        formulaKind: amounts.formulaKind,
        ratePercent: new Prisma.Decimal(amounts.ratePercent.toFixed(4)),
        contractMonths: amounts.contractMonths,
        serviceYears: new Prisma.Decimal(amounts.serviceYears.toFixed(4)),
        monthlyEligibleEarnings: moneyDecimal(amounts.monthlyEligibleEarnings),
        eligibleGrossEarnings: moneyDecimal(amounts.estimatedGrossEarnings),
        grossAmount: moneyDecimal(amounts.estimatedGrossGratuity),
        taxAmount: moneyDecimal(amounts.estimatedTax),
        netAmount: moneyDecimal(amounts.estimatedNetGratuity),
        accruedAmount: moneyDecimal(amounts.accruedAmount),
        accrualThroughDate: startOfUtcDay(asOf),
        estimatedAt: status === "ESTIMATED" ? now : undefined,
        calculatedAt: status === "CALCULATED" ? now : undefined,
        voidedAt: null,
        voidedByUserId: null,
        voidReason: null,
        taxRemittanceStatus:
          amounts.estimatedTax > 0 ? "PENDING" : "NOT_APPLICABLE",
        earlyExitGratuity: earlyExit,
        calculationSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });

    await tx.auditEvent.create({
      data: {
        userId: input.actorUserId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "EmployeeGratuitySettlement",
        entityId: settlement.id,
        description: `Recalculated gratuity settlement for contract ${contract.id} (${status}${
          earlyExit ? `, contract ends early: ${EARLY_EXIT_LABELS[earlyExit].toLowerCase()}` : ""
        }).`,
        newValues: {
          status,
          ...(earlyExit
            ? { earlyExit, lastDay: endDate.toISOString().slice(0, 10) }
            : {}),
          grossAmount: amounts.estimatedGrossGratuity,
          taxAmount: amounts.estimatedTax,
          netAmount: amounts.estimatedNetGratuity,
        },
        ipAddress: input.metadata.ipAddress,
        userAgent: input.metadata.userAgent,
        clientHostName: input.metadata.clientHostName,
      },
    });
    return settlement.id;
  });

  return { settlementId, status, amounts };
}
