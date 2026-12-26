"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  ConcurrentChangeError,
  assertClaimed,
  concurrencyAwareErrorMessage,
  lockAdvisoryXact,
} from "@/src/lib/db-concurrency";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  getGratuityFallbackPolicyInput,
  getGratuityPolicyAsOf,
  toGratuityPolicyInput,
} from "@/src/modules/payroll/data/get-gratuity-policy";
import {
  buildCorrectionDeltaEmployeeSnapshot,
  toPayslipCreateData,
} from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import { toPayslipBankAccountInputs } from "@/src/modules/payroll/lib/employee-bank-account-adapter";
import {
  aggregateIncludedPayRunTotals,
  type PayRunMembershipStatus,
} from "@/src/modules/payroll/lib/pay-run-membership";
import {
  EARLY_EXIT_LABELS,
  earlyExitBlocker,
  gratuityEnd,
  parseEarlyExitGratuity,
  snapshotEndDate,
} from "@/src/modules/payroll/lib/gratuity-early-exit";
import { recalculateBlocker } from "@/src/modules/payroll/lib/gratuity-undo";
import { applyFixedBankAllocations } from "@/src/modules/payroll/lib/payslip-preview";
import { toStatutoryAsOfKey } from "@/src/modules/payroll/lib/statutory-as-of";
import { releaseGratuity, type ReleaseGratuityResult } from "@/src/modules/payroll/services/release-gratuity";
import { rebuildDraftPayslipFromLineItems } from "@/src/modules/payroll/services/recalculate-draft-pay-run";
import { computeSettlementAmounts } from "@/src/modules/payroll/services/gratuity-settlement";
import { sumActualEligibleContractEarnings } from "@/src/modules/payroll/services/actual-gratuity-earnings";
import { loadPayrollOrganizationName } from "@/src/modules/payroll/services/sync-correction-delta-lines";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";

export type GratuitySettlementFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

const GRATUITY_MOVED_ON = "Someone else changed this gratuity at the same time. Refresh the page to see where it is now.";

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function revalidateGratuitySettlementPaths(options?: {
  employeeId?: string;
  contractId?: string;
}) {
  revalidatePath("/payroll/gratuity");
  revalidatePath("/payroll/settings/gratuity");
  revalidatePath("/payroll/runs");
  if (options?.employeeId && options?.contractId) {
    revalidatePath(
      `/people/employees/${options.employeeId}/contracts/${options.contractId}`,
    );
  }
}

function moneyDecimal(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value.toFixed(2));
}

function startOfUtcDay(value: Date): Date {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

async function loadContractForSettlement(contractId: string) {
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

export async function recalculateGratuitySettlement(
  _previousState: GratuitySettlementFormState,
  formData: FormData,
): Promise<GratuitySettlementFormState> {
  const actor = await requireActor("payroll.view", "payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const contractId = textValue(formData, "contractId");

  if (!contractId) {
    return { status: "error", message: "Contract is required." };
  }

  const contract = await loadContractForSettlement(contractId);

  if (!contract) {
    return { status: "error", message: "We couldn't find this contract. It may have been deleted — refresh the page." };
  }

  if (!contract.gratuityEligible) {
    return {
      status: "error",
      message: "This contract doesn't earn gratuity. If it should, edit the contract and tick “Employee is eligible for gratuity under this contract”.",
    };
  }

  const baseSalary = contract.baseSalary?.toString();
  if (baseSalary === undefined) {
    return { status: "error", message: "This contract has no salary yet. Enter it first; gratuity is worked out from it." };
  }

  const settled = recalculateBlocker(contract.gratuitySettlement?.status ?? "");
  if (settled) {
    return { status: "error", message: settled };
  }

  // A contract that ends early needs a choice from someone who runs payroll.
  const { end: lastDay, early } = gratuityEnd(contract);
  const earlyExit = early
    ? parseEarlyExitGratuity(textValue(formData, "earlyExit"))
    : null;
  if (early) {
    const manager = await requireActor("payroll.manage");
    if (!manager.ok) {
      return { status: "error", message: manager.message };
    }
    if (!earlyExit) {
      return {
        status: "error",
        message:
          "This contract ends early. Choose gratuity for time worked or no gratuity.",
        fieldErrors: { earlyExit: "Choose one." },
      };
    }
  }

  const asOf = new Date();
  const policyAsOf = lastDay ?? asOf;
  const policy = await getGratuityPolicyAsOf(policyAsOf);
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
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Gratuity couldn't be worked out for this contract. Check the contract's dates and pay, then try again.",
    };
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

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });
  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      // Somebody may have approved it while this was being worked out.
      const [held] = await tx.$queryRaw<{ status: string }[]>(Prisma.sql`SELECT "status"::text AS "status" FROM "payroll"."employee_gratuity_settlements" WHERE "contractId" = ${contract.id} FOR UPDATE`);
      const blocked = recalculateBlocker(held?.status ?? "");
      if (blocked) throw new ConcurrentChangeError(blocked);

      const settlement = await tx.employeeGratuitySettlement.upsert({
        where: { contractId: contract.id },
        create: {
          organizationId: organization.id,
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
          userId: actor.actor.userId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "EmployeeGratuitySettlement",
          entityId: settlement.id,
          description: `Recalculated gratuity settlement for contract ${contractId} (${status}${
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
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    console.error("recalculateGratuitySettlement failed:", error);
    return {
      status: "error",
      message: concurrencyAwareErrorMessage(error, "Could not recalculate the gratuity settlement."),
    };
  }

  revalidateGratuitySettlementPaths({
    employeeId: contract.employeeId,
    contractId,
  });
  return {
    status: "success",
    message: !earlyExit
      ? `Gratuity settlement ${status.toLowerCase()}.`
      : earlyExit === "NONE"
        ? "Saved: no gratuity."
        : amounts.ineligibleReason
          ? `Saved with no gratuity. ${amounts.ineligibleReason}`
          : "Saved: gratuity for time worked.",
  };
}

export async function approveGratuitySettlement(
  _previousState: GratuitySettlementFormState,
  formData: FormData,
): Promise<GratuitySettlementFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const settlementId = textValue(formData, "settlementId");

  if (!settlementId) {
    return { status: "error", message: "Something went wrong opening this gratuity settlement. Refresh the page and try again." };
  }

  const settlement = await prisma.employeeGratuitySettlement.findUnique({
    where: { id: settlementId },
    select: {
      id: true,
      status: true,
      contractId: true,
      employeeId: true,
      netAmount: true,
      updatedAt: true,
      earlyExitGratuity: true,
      calculationSnapshot: true,
      contract: { select: { endDate: true, terminationDate: true } },
    },
  });

  if (!settlement) {
    return { status: "error", message: "We couldn't find this settlement. It may have been deleted — refresh the page." };
  }

  if (
    settlement.status !== "CALCULATED" &&
    settlement.status !== "ESTIMATED"
  ) {
    return {
      status: "error",
      message: "This gratuity can't be approved at its current step. Refresh the page to see where it is now.",
    };
  }

  const blocker = earlyExitBlocker({
    contract: settlement.contract,
    choice: parseEarlyExitGratuity(settlement.earlyExitGratuity),
    calculatedTo: snapshotEndDate(settlement.calculationSnapshot),
  });
  if (blocker) {
    return { status: "error", message: blocker };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();

  const approved = await prisma.$transaction(async (tx) => {
    const claimed = await tx.employeeGratuitySettlement.updateMany({
      // The amount approved is the one read above, or nothing is approved.
      where: { id: settlement.id, status: settlement.status, updatedAt: settlement.updatedAt },
      data: {
        status: "APPROVED",
        approvedAt: now,
        approvedByUserId: actor.actor.userId,
      },
    });

    if (claimed.count !== 1) return false;

    await tx.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "EmployeeGratuitySettlement",
        entityId: settlement.id,
        description: `Approved gratuity settlement ${settlement.id}.`,
        newValues: {
          status: "APPROVED",
          netAmount: settlement.netAmount.toString(),
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
    return true;
  });
  if (!approved) {
    return { status: "error", message: GRATUITY_MOVED_ON };
  }

  revalidateGratuitySettlementPaths({
    employeeId: settlement.employeeId,
    contractId: settlement.contractId,
  });
  return { status: "success", message: "Gratuity settlement approved." };
}

export async function voidGratuitySettlement(
  _previousState: GratuitySettlementFormState,
  formData: FormData,
): Promise<GratuitySettlementFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const settlementId = textValue(formData, "settlementId");
  const reason = textValue(formData, "reason");

  if (!settlementId) {
    return { status: "error", message: "Something went wrong opening this gratuity settlement. Refresh the page and try again." };
  }

  if (!reason) {
    return {
      status: "error",
      message: "A void reason is required.",
      fieldErrors: { reason: "Enter a reason." },
    };
  }

  const released = await releaseAs("void", { settlementId, reason, actorUserId: actor.actor.userId, formData });
  if (!released.ok) return { status: "error", message: released.message };
  return { status: "success", message: "Gratuity settlement voided." };
}

/** Shared by undo and void: runs the release, then refreshes the screens that show it. */
async function releaseAs(
  to: "undo" | "void",
  input: { settlementId: string; reason: string; actorUserId: string; formData: FormData },
): Promise<ReleaseGratuityResult> {
  const organization = await resolvePayrollOrganization({ actorUserId: input.actorUserId });
  try {
    const released = await releaseGratuity({
      settlementId: input.settlementId,
      organizationId: organization.id,
      actorUserId: input.actorUserId,
      reason: input.reason,
      to,
      metadata: await getAuditRequestMetadata(input.formData),
    });
    if (released.ok) {
      revalidateGratuitySettlementPaths(released);
      if (released.payRun) revalidatePath(`/payroll/runs/${released.payRun.id}`);
    }
    return released;
  } catch (error) {
    console.error(`releaseGratuity (${to}) failed:`, error);
    return {
      ok: false,
      message: concurrencyAwareErrorMessage(error, "This gratuity couldn't be changed. Refresh the page and try again."),
    };
  }
}

/** Takes back an approval given by mistake, with the same permission as approving. */
export async function undoGratuityApproval(
  _previousState: GratuitySettlementFormState,
  formData: FormData,
): Promise<GratuitySettlementFormState> {
  const actor = await requireActor("payroll.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const settlementId = textValue(formData, "settlementId");
  const reason = textValue(formData, "reason").slice(0, 500);
  if (!settlementId) {
    return { status: "error", message: "Something went wrong opening this gratuity settlement. Refresh the page and try again." };
  }
  if (!reason) {
    return {
      status: "error",
      message: "Say briefly why you are undoing the approval.",
      fieldErrors: { reason: "A short reason is required." },
    };
  }

  const released = await releaseAs("undo", { settlementId, reason, actorUserId: actor.actor.userId, formData });
  if (!released.ok) return { status: "error", message: released.message };
  return {
    status: "success",
    message: `Approval undone.${released.payRun ? ` The gratuity is off pay run ${released.payRun.runNumber}.` : ""} You can work it out again, then approve it.`,
  };
}

export async function scheduleGratuitySettlement(
  _previousState: GratuitySettlementFormState,
  formData: FormData,
): Promise<GratuitySettlementFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const settlementId = textValue(formData, "settlementId");
  const payRunId = textValue(formData, "payRunId");

  if (!settlementId || !payRunId) {
    return {
      status: "error",
      message: "Settlement and pay run are required.",
    };
  }

  const settlement = await prisma.employeeGratuitySettlement.findUnique({
    where: { id: settlementId },
    select: {
      id: true,
      status: true,
      contractId: true,
      employeeId: true,
      organizationId: true,
      updatedAt: true,
      currency: true,
      grossAmount: true,
      taxAmount: true,
      netAmount: true,
      earlyExitGratuity: true,
      calculationSnapshot: true,
      contract: { select: { endDate: true, terminationDate: true } },
      employee: {
        select: {
          id: true,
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
    },
  });

  if (!settlement) {
    return { status: "error", message: "We couldn't find this settlement. It may have been deleted — refresh the page." };
  }

  if (settlement.status !== "APPROVED") {
    return {
      status: "error",
      message: "Approve this gratuity first, then add it to a pay run.",
    };
  }

  const blocker = earlyExitBlocker({
    contract: settlement.contract,
    choice: parseEarlyExitGratuity(settlement.earlyExitGratuity),
    calculatedTo: snapshotEndDate(settlement.calculationSnapshot),
  });
  if (blocker) {
    return { status: "error", message: blocker };
  }

  const payRun = await prisma.payRun.findUnique({
    where: { id: payRunId },
    include: {
      payrollPeriod: {
        select: {
          id: true,
          name: true,
          periodStart: true,
          periodEnd: true,
        },
      },
      payslips: {
        where: { employeeId: settlement.employeeId },
        select: {
          id: true,
          status: true,
          employeeId: true,
          employeeNumber: true,
          employeeName: true,
        },
      },
    },
  });

  if (!payRun || payRun.organizationId !== settlement.organizationId) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  if (payRun.status !== "DRAFT") {
    return {
      status: "error",
      message: "Choose a pay run that is still a draft.",
    };
  }

  const gross = Number(settlement.grossAmount.toString());
  const tax = Number(settlement.taxAmount.toString());
  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();

  try {
    const payslipId = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "pay-run", payRun.id);
      const [held] = await tx.$queryRaw<{ status: string }[]>(Prisma.sql`SELECT "status"::text AS "status" FROM "payroll"."pay_runs" WHERE "id" = ${payRun.id} FOR UPDATE`);
      if (held?.status !== "DRAFT") {
        throw new ConcurrentChangeError("This pay run is no longer a draft. Refresh the page and choose another.");
      }
      // Claimed first, so an amount undone and approved again meanwhile is never added at its old figure.
      assertClaimed(
        await tx.employeeGratuitySettlement.updateMany({
          where: { id: settlement.id, status: "APPROVED", updatedAt: settlement.updatedAt },
          data: { status: "SCHEDULED", payRunId: payRun.id, scheduledAt: now },
        }),
        GRATUITY_MOVED_ON,
      );

      let payslip = payRun.payslips[0] ?? null;

      if (!payslip) {
        if (payRun.runKind !== "OFF_CYCLE") {
          throw new Error(
            "Include the employee on this draft pay run first",
          );
        }

        const employeeName =
          `${settlement.employee.preferredName ?? settlement.employee.firstName} ${settlement.employee.lastName}`.trim();
        const organizationName = await loadPayrollOrganizationName(
          settlement.organizationId,
        );
        const periodAsOf = toStatutoryAsOfKey(payRun.payrollPeriod.periodEnd);
        const lineItems = [
          {
            lineType: "EARNING" as const,
            code: "GRATUITY",
            label: "Contract gratuity",
            amount: gross,
            isTaxable: false,
            notes: null,
          },
          ...(tax > 0
            ? [
                {
                  lineType: "DEDUCTION" as const,
                  code: "GRATUITY_TAX",
                  label: "Gratuity tax withholding",
                  amount: tax,
                  isTaxable: false,
                  notes: null,
                },
              ]
            : []),
        ];

        const snapshot = buildCorrectionDeltaEmployeeSnapshot({
          employeeId: settlement.employeeId,
          currency: settlement.currency,
          employeeNumber: settlement.employee.employeeNumber,
          employeeName,
          nisNumber: settlement.employee.nisNumber,
          birNumber: settlement.employee.birNumber,
          jobTitle: settlement.employee.position?.title ?? null,
          departmentName: settlement.employee.department?.name ?? null,
          payFrequency: "MONTHLY",
          paymentMethod: "BANK_TRANSFER",
          organizationName,
          periodLabel: payRun.payrollPeriod.name,
          periodAsOf,
          lineItems,
          isReady: true,
          blockingIssues: [],
        });

        const bankProfile = await tx.employee.findUnique({
          where: { id: settlement.employeeId },
          select: {
            bankAccounts: {
              where: { isActive: true, archivedAt: null },
              orderBy: [{ sortOrder: "asc" }],
              select: {
                id: true,
                bankName: true,
                branchName: true,
                accountNumber: true,
                accountNumberLastFour: true,
                accountHolderName: true,
                accountType: true,
                isPrimary: true,
                sortOrder: true,
                financialInstitutionId: true,
              },
            },
            payrollAllocations: {
              where: { isActive: true },
              orderBy: [{ priority: "asc" }],
              select: {
                employeeBankAccountId: true,
                allocationType: true,
                fixedAmount: true,
                percentage: true,
                receivesRemainder: true,
                isActive: true,
                priority: true,
              },
            },
          },
        });

        if (bankProfile && bankProfile.bankAccounts.length > 0) {
          const bankInputs = toPayslipBankAccountInputs({
            accounts: bankProfile.bankAccounts,
            allocations: bankProfile.payrollAllocations.map((row) => ({
              employeeBankAccountId: row.employeeBankAccountId,
              allocationType: row.allocationType,
              fixedAmount: row.fixedAmount?.toString() ?? null,
              percentage: row.percentage?.toString() ?? null,
              receivesRemainder: row.receivesRemainder,
              isActive: row.isActive,
              priority: row.priority,
            })),
          });
          const allocated = applyFixedBankAllocations({
            availableAfterStatutory: snapshot.netPay,
            accounts: bankInputs,
          });
          snapshot.snapshot.payslip.bankDistribution =
            allocated.lines.length > 0 ? allocated.lines : null;
        }

        const created = await tx.payslip.create({
          data: toPayslipCreateData({
            organizationId: settlement.organizationId,
            payRunId: payRun.id,
            payrollPeriodId: payRun.payrollPeriod.id,
            row: snapshot,
            status: "DRAFT",
          }),
          select: { id: true },
        });

        await tx.payrollLineItem.createMany({
          data: lineItems.map((line) => ({
            organizationId: settlement.organizationId,
            payRunId: payRun.id,
            payslipId: created.id,
            employeeId: settlement.employeeId,
            lineType: line.lineType,
            code: line.code as "GRATUITY" | "GRATUITY_TAX",
            label: line.label,
            amount: moneyDecimal(line.amount),
            isTaxable: line.isTaxable,
            notes: line.notes,
            createdById: actor.actor.userId,
          })),
        });

        const siblingPayslips = await tx.payslip.findMany({
          where: { payRunId: payRun.id },
          select: {
            id: true,
            status: true,
            grossPay: true,
            totalDeductions: true,
            netPay: true,
          },
        });

        const totals = aggregateIncludedPayRunTotals(
          siblingPayslips.map((slip) => ({
            status: slip.status as PayRunMembershipStatus,
            grossPay:
              slip.id === created.id
                ? snapshot.grossPay
                : Number(slip.grossPay.toString()),
            totalDeductions:
              slip.id === created.id
                ? snapshot.totalDeductions
                : Number(slip.totalDeductions.toString()),
            netPay:
              slip.id === created.id
                ? snapshot.netPay
                : Number(slip.netPay.toString()),
          })),
        );

        await tx.payRun.update({
          where: { id: payRun.id },
          data: {
            employeeCount: totals.employeeCount,
            totalGross: moneyDecimal(totals.totalGross),
            totalDeductions: moneyDecimal(totals.totalDeductions),
            totalNet: moneyDecimal(totals.totalNet),
          },
        });

        payslip = {
          id: created.id,
          status: "DRAFT",
          employeeId: settlement.employeeId,
          employeeNumber: settlement.employee.employeeNumber,
          employeeName,
        };
      } else {
        if (payslip.status !== "DRAFT") {
          throw new Error(
            "Gratuity can only be added to an included draft payslip.",
          );
        }

        await tx.payrollLineItem.deleteMany({
          where: {
            payslipId: payslip.id,
            code: { in: ["GRATUITY", "GRATUITY_TAX"] },
          },
        });

        await tx.payrollLineItem.create({
          data: {
            organizationId: settlement.organizationId,
            payRunId: payRun.id,
            payslipId: payslip.id,
            employeeId: settlement.employeeId,
            lineType: "EARNING",
            code: "GRATUITY",
            label: "Contract gratuity",
            amount: moneyDecimal(gross),
            isTaxable: false,
            notes: null,
            createdById: actor.actor.userId,
          },
        });

        if (tax > 0) {
          await tx.payrollLineItem.create({
            data: {
              organizationId: settlement.organizationId,
              payRunId: payRun.id,
              payslipId: payslip.id,
              employeeId: settlement.employeeId,
              lineType: "DEDUCTION",
              code: "GRATUITY_TAX",
              label: "Gratuity tax withholding",
              amount: moneyDecimal(tax),
              isTaxable: false,
              notes: null,
              createdById: actor.actor.userId,
            },
          });
        }
      }

      await tx.employeeGratuitySettlement.update({
        where: { id: settlement.id },
        data: { payslipId: payslip.id },
      });

      return payslip.id;
    });

    if (payRun.payslips.length > 0) {
      const recalculated = await rebuildDraftPayslipFromLineItems({
        payRun: {
          id: payRun.id,
          organizationId: payRun.organizationId,
          status: payRun.status,
          runKind: payRun.runKind,
          payrollPeriod: payRun.payrollPeriod,
        },
        payslip: await prisma.payslip.findUniqueOrThrow({
          where: { id: payslipId },
          select: {
            id: true,
            status: true,
            employeeId: true,
            employeeNumber: true,
            employeeName: true,
            lineItems: {
              select: {
                lineType: true,
                code: true,
                label: true,
                amount: true,
                isTaxable: true,
                notes: true,
              },
            },
          },
        }),
        siblingPayslips: await prisma.payslip.findMany({
          where: { payRunId: payRun.id },
          select: {
            id: true,
            status: true,
            grossPay: true,
            totalDeductions: true,
            netPay: true,
          },
        }),
      });

      if (!recalculated.ok) {
        return { status: "error", message: recalculated.message };
      }
    }

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "EmployeeGratuitySettlement",
        entityId: settlement.id,
        description: `Scheduled gratuity settlement onto pay run ${payRun.runNumber}.`,
        newValues: {
          status: "SCHEDULED",
          payRunId: payRun.id,
          payslipId,
          grossAmount: gross,
          taxAmount: tax,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  } catch (error) {
    console.error("scheduleGratuitySettlement failed:", error);
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not schedule the gratuity settlement.",
    };
  }

  revalidateGratuitySettlementPaths({
    employeeId: settlement.employeeId,
    contractId: settlement.contractId,
  });
  revalidatePath(`/payroll/runs/${payRunId}`);
  return {
    status: "success",
    message: "Gratuity settlement scheduled on the draft pay run.",
  };
}

export async function markGratuityTaxRemitted(
  _previousState: GratuitySettlementFormState,
  formData: FormData,
): Promise<GratuitySettlementFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const settlementId = textValue(formData, "settlementId");
  const reference = textValue(formData, "reference");

  if (!settlementId) {
    return { status: "error", message: "Something went wrong opening this gratuity settlement. Refresh the page and try again." };
  }

  if (!reference) {
    return {
      status: "error",
      message: "A remittance reference is required.",
      fieldErrors: { reference: "Enter a remittance reference." },
    };
  }

  const organization = await resolvePayrollOrganization({ actorUserId: actor.actor.userId });
  const settlement = await prisma.employeeGratuitySettlement.findFirst({
    where: { id: settlementId, organizationId: organization.id },
    select: {
      id: true,
      status: true,
      contractId: true,
      employeeId: true,
      taxAmount: true,
      taxRemittanceStatus: true,
    },
  });

  if (!settlement) {
    return { status: "error", message: "We couldn't find this settlement. It may have been deleted — refresh the page." };
  }

  if (settlement.status === "VOID") {
    return { status: "error", message: "This gratuity was cancelled, so there is no tax to pay over for it." };
  }

  if (Number(settlement.taxAmount.toString()) <= 0) {
    return {
      status: "error",
      message: "This settlement has no gratuity tax to remit.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const now = new Date();

  await prisma.employeeGratuitySettlement.update({
    where: { id: settlement.id },
    data: {
      taxRemittanceStatus: "REMITTED",
      taxRemittedAt: now,
      taxRemittedByUserId: actor.actor.userId,
      taxRemittanceReference: reference,
    },
  });

  await prisma.auditEvent.create({
    data: {
      userId: actor.actor.userId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "EmployeeGratuitySettlement",
      entityId: settlement.id,
      description: `Marked gratuity tax remitted for settlement ${settlement.id}.`,
      newValues: {
        taxRemittanceStatus: "REMITTED",
        taxRemittanceReference: reference,
      },
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });

  revalidateGratuitySettlementPaths({
    employeeId: settlement.employeeId,
    contractId: settlement.contractId,
  });
  return { status: "success", message: "Gratuity tax marked as remitted." };
}

async function loadRemittedGratuitySettlement(
  settlementId: string,
  actorUserId: string,
) {
  const organization = await resolvePayrollOrganization({ actorUserId });
  return prisma.employeeGratuitySettlement.findFirst({
    where: { id: settlementId, organizationId: organization.id },
    select: {
      id: true,
      contractId: true,
      employeeId: true,
      taxRemittanceStatus: true,
      taxRemittanceReference: true,
      taxRemittedAt: true,
    },
  });
}

/**
 * Fix the reference or date on gratuity tax already marked remitted.
 * Audited with before/after values and the reason.
 */
export async function correctGratuityTaxRemittance(
  _previousState: GratuitySettlementFormState,
  formData: FormData,
): Promise<GratuitySettlementFormState> {
  const actor = await requireActor("payroll.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const settlementId = textValue(formData, "settlementId");
  const reference = textValue(formData, "reference");
  const remittedOn = textValue(formData, "remittedOn");
  const reason = textValue(formData, "reason");

  if (!settlementId) {
    return { status: "error", message: "Something went wrong opening this gratuity settlement. Refresh the page and try again." };
  }
  if (!reference) {
    return {
      status: "error",
      message: "A remittance reference is required.",
      fieldErrors: { reference: "Enter a remittance reference." },
    };
  }
  let remittedAt: Date | null = null;
  if (remittedOn) {
    const parsed = new Date(`${remittedOn}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return {
        status: "error",
        message: "Enter the date the tax was paid over as day/month/year.",
        fieldErrors: { remittedOn: "Use a valid date." },
      };
    }
    remittedAt = parsed;
  }
  if (!reason) {
    return {
      status: "error",
      message: "Say briefly why you are correcting it.",
      fieldErrors: { reason: "A short reason is required." },
    };
  }

  const settlement = await loadRemittedGratuitySettlement(
    settlementId,
    actor.actor.userId,
  );
  if (!settlement) {
    return { status: "error", message: "We couldn't find this settlement. It may have been deleted — refresh the page." };
  }
  if (settlement.taxRemittanceStatus !== "REMITTED") {
    return {
      status: "error",
      message: "This gratuity tax is not marked remitted, so there is nothing to correct.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const nextRemittedAt = remittedAt ?? settlement.taxRemittedAt ?? new Date();

  await prisma.$transaction(async (transaction) => {
    await transaction.employeeGratuitySettlement.update({
      where: { id: settlement.id },
      data: {
        taxRemittanceReference: reference,
        taxRemittedAt: nextRemittedAt,
      },
    });
    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "EmployeeGratuitySettlement",
        entityId: settlement.id,
        description: `Corrected gratuity tax remittance details for settlement ${settlement.id}. Reason: ${reason}`,
        oldValues: {
          taxRemittanceReference: settlement.taxRemittanceReference,
          taxRemittedAt: settlement.taxRemittedAt?.toISOString() ?? null,
        },
        newValues: {
          taxRemittanceReference: reference,
          taxRemittedAt: nextRemittedAt.toISOString(),
          reason,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  revalidateGratuitySettlementPaths({
    employeeId: settlement.employeeId,
    contractId: settlement.contractId,
  });
  return { status: "success", message: "Gratuity tax remittance corrected." };
}

/**
 * Take back a "remitted" mark made by mistake. Tax goes back to Pending,
 * the reference is kept for the next try, and the reason is audited.
 */
export async function undoGratuityTaxRemitted(
  _previousState: GratuitySettlementFormState,
  formData: FormData,
): Promise<GratuitySettlementFormState> {
  const actor = await requireActor("payroll.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const settlementId = textValue(formData, "settlementId");
  const reason = textValue(formData, "reason");
  if (!settlementId) {
    return { status: "error", message: "Something went wrong opening this gratuity settlement. Refresh the page and try again." };
  }
  if (!reason) {
    return {
      status: "error",
      message: "Say briefly why you are undoing it.",
      fieldErrors: { reason: "A short reason is required." },
    };
  }

  const settlement = await loadRemittedGratuitySettlement(
    settlementId,
    actor.actor.userId,
  );
  if (!settlement) {
    return { status: "error", message: "We couldn't find this settlement. It may have been deleted — refresh the page." };
  }
  if (settlement.taxRemittanceStatus !== "REMITTED") {
    return {
      status: "error",
      message: "This gratuity tax is not marked remitted, so there is nothing to undo.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  await prisma.$transaction(async (transaction) => {
    await transaction.employeeGratuitySettlement.update({
      where: { id: settlement.id },
      data: {
        taxRemittanceStatus: "PENDING",
        taxRemittedAt: null,
        taxRemittedByUserId: null,
      },
    });
    await transaction.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "EmployeeGratuitySettlement",
        entityId: settlement.id,
        description: `Undid gratuity tax remitted for settlement ${settlement.id}. Reason: ${reason}`,
        oldValues: {
          taxRemittanceStatus: "REMITTED",
          taxRemittanceReference: settlement.taxRemittanceReference,
          taxRemittedAt: settlement.taxRemittedAt?.toISOString() ?? null,
        },
        newValues: { taxRemittanceStatus: "PENDING", reason },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  });

  revalidateGratuitySettlementPaths({
    employeeId: settlement.employeeId,
    contractId: settlement.contractId,
  });
  return { status: "success", message: "Gratuity tax is back to Pending." };
}
