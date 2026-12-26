"use server";
import { getPayrollRetention } from "@/src/modules/payroll/data/payroll-retention";
import { retentionBlockedMessage, retentionBlocksDelete } from "@/src/modules/payroll/lib/payroll-retention";
import { enqueuePayEngineJob, payRunBusyReason } from "@/src/modules/payroll/jobs/pay-engine-jobs";
import { describeRegistryApprovalGaps, findRegistryApprovalGaps } from "@/src/modules/registry/services/registry-payroll-check";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { handBackCancelledPayRunNumbers, takePayRunNumber } from "@/src/modules/payroll/services/pay-run-number";
import { undoPayRunEffects } from "@/src/modules/payroll/services/undo-pay-run-effects";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  ConcurrentChangeError,
  assertClaimed,
  concurrencyAwareErrorMessage,
  expectedErrorMessage,
  lockAdvisoryXact,
} from "@/src/lib/db-concurrency";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { getPayrollReadiness } from "@/src/modules/payroll/data/get-payroll-readiness";
import { buildMonthlyPeriodBounds } from "@/src/modules/payroll/lib/pay-period";
import { suspensionExclusionReason } from "@/src/modules/payroll/lib/payroll-suspension";
import { findLeftOutPeople } from "@/src/modules/payroll/data/get-left-out-people";
import { waitsForContractOrSalary, type LeftOutPerson } from "@/src/modules/payroll/lib/left-out";
import { loadSuspendedEmployeesForPeriod } from "@/src/modules/payroll/services/payroll-suspensions";
import { endedContractReason } from "@/src/modules/payroll/lib/ended-contract-exclusion";
import {
  effectivePayRunPayeeGroup,
  LEGACY_REGULAR_PAYEE_GROUP,
  parsePayRunPayeeGroup,
  payRunPayeeGroupLabel,
} from "@/src/modules/payroll/lib/pay-run-payee-group";
import {
  aggregatePayRunTotals,
  buildEmployeePayRunSnapshots,
  toPayslipCreateData,
  type PayRunEmployeeSnapshot,
} from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import {
  aggregateIncludedPayRunTotals,
  filterIncludedPayRunRows,
  normalizeExclusionReason,
  type PayRunMembershipStatus,
} from "@/src/modules/payroll/lib/pay-run-membership";
import { checkPayrollApprover, payRunPreparers, payrollTwoPersonRule } from "@/src/modules/approvals/services/payroll-approval-guard";
import { APPROVED_IT_REASON } from "@/src/modules/payroll/lib/pay-run-moves";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { deletePayRunDependents } from "@/src/modules/payroll/lib/delete-pay-run-dependents";
import { deletePayrollPeriodDependents } from "@/src/modules/payroll/lib/delete-payroll-period-dependents";
import { planPeriodAfterPayRunDelete } from "@/src/modules/payroll/lib/pay-run-delete";
import {
  collectPayRunNotificationRefs,
  purgeNotificationsForRelatedEntities,
} from "@/src/modules/notifications/services/purge-related-notifications";
import {
  canApprovePayRun,
  canClosePayRun,
  canDeletePayRun,
  POSTED_PAY_RUN_DELETE_OFF_MESSAGE,
  payRunStatusLabel,
  canPostPayRun,
  canRecalculatePayRun,
  canReconcilePayRun,
  isPayRunEditable,
  isPayRunPosted,
} from "@/src/modules/payroll/lib/pay-run-lifecycle";
import {
  batchStatusCountsAsDisburseSent,
  decidePayRunClose,
} from "@/src/modules/payroll/lib/pay-run-close-policy";
import { isEmailSetUp } from "@/src/modules/notifications/services/smtp-config";
import { summarizePayslipDelivery } from "@/src/modules/payroll/lib/payslip-release";
import {
  notifyPayRunApproved,
  notifyPayRunCalculated,
  notifyPayRunReadyForReview,
} from "@/src/modules/payroll/services/notify-payroll-events";
import { finalPayHold, finishFinalPaysForPayRun, putApprovedFinalPaysOn } from "@/src/modules/payroll/services/final-pay";
import { gratuityTaxHeld, LEFT_OUT_GRATUITY } from "@/src/modules/payroll/lib/gratuity-on-run";
import { finishPaidGratuitiesForPayRun } from "@/src/modules/payroll/services/finish-paid-gratuities";
import { releaseGratuity } from "@/src/modules/payroll/services/release-gratuity";
import { postPayRunInTransaction } from "@/src/modules/payroll/services/post-pay-run";
import {
  recalculateDraftPayRunCore,
  rebuildDraftPayslipFromLineItems,
} from "@/src/modules/payroll/services/recalculate-draft-pay-run";
import { createSupplementalRun } from "@/src/modules/payroll/services/create-supplemental-run";
import { releasePayRunPayslipsCore } from "@/src/modules/payroll/services/release-pay-run-payslips";
import { retryPayRunPayslipEmailDeliveryCore } from "@/src/modules/payroll/services/retry-payslip-email-delivery";
import {
} from "@/src/modules/payroll/services/sync-correction-delta-lines";
import {
  findEmployeesBlockedFromPayRun,
  formatBlockedEmployees,
} from "@/src/modules/payroll/lib/pay-run-readiness-gate";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import {
  ADDITIONAL_DEDUCTION_LABEL,
  ADDITIONAL_DEDUCTION_NOTES,
  DRAFT_VARIABLE_EARNING_LABELS,
  PERIOD_SALARY_OVERRIDE_LABEL,
  PERIOD_SALARY_OVERRIDE_NOTES,
  isDraftAdditionalDeductionLine,
  isDraftPeriodSalaryOverrideLine,
  isDraftVariableEarningCode,
  parseDraftAdjustmentFieldName,
  periodSalaryOverrideDelta,
} from "@/src/modules/payroll/lib/pay-run-draft-adjustments";
import { roundToCents } from "@/src/modules/payroll/lib/money";
import { isAutoGeneratedCorrectionLine } from "@/src/modules/payroll/lib/payroll-correction-delta";

export type PayRunFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function decimalNumber(value: { toString(): string }): number {
  return Number(value.toString());
}

function moneyValue(formData: FormData, key: string): number | null {
  const raw = textValue(formData, key).replaceAll(",", "");
  if (!raw) {
    return null;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? roundToCents(value) : null;
}

function normalizeLineItemCode(
  value: string,
  lineType: "EARNING" | "DEDUCTION",
):
  | "CORRECTION_EARNING"
  | "CORRECTION_DEDUCTION"
  | "OVERTIME"
  | "BONUS"
  | "COMMISSION"
  | "OTHER_EARNING"
  | "OTHER_DEDUCTION"
  | "GRATUITY"
  | "GRATUITY_TAX" {
  const normalized = value.toUpperCase();
  const earningCodes = new Set([
    "CORRECTION_EARNING",
    "OVERTIME",
    "BONUS",
    "COMMISSION",
    "OTHER_EARNING",
    "GRATUITY",
  ]);
  const deductionCodes = new Set([
    "CORRECTION_DEDUCTION",
    "OTHER_DEDUCTION",
    "GRATUITY_TAX",
  ]);

  if (lineType === "EARNING" && earningCodes.has(normalized)) {
    return normalized as "CORRECTION_EARNING";
  }

  if (lineType === "DEDUCTION" && deductionCodes.has(normalized)) {
    return normalized as "CORRECTION_DEDUCTION";
  }

  return lineType === "EARNING" ? "OTHER_EARNING" : "OTHER_DEDUCTION";
}

function payRunTotalsFromMembership(
  payslips: Array<{
    status: PayRunMembershipStatus;
    grossPay: { toString(): string };
    totalDeductions: { toString(): string };
    netPay: { toString(): string };
  }>,
) {
  return aggregateIncludedPayRunTotals(
    payslips.map((slip) => ({
      status: slip.status,
      grossPay: decimalNumber(slip.grossPay),
      totalDeductions: decimalNumber(slip.totalDeductions),
      netPay: decimalNumber(slip.netPay),
    })),
  );
}

async function applyPayRunTotals(
  transaction: Prisma.TransactionClient,
  payRunId: string,
  payslips: Array<{
    status: PayRunMembershipStatus;
    grossPay: { toString(): string };
    totalDeductions: { toString(): string };
    netPay: { toString(): string };
  }>,
  currentStatus: string,
) {
  const totals = payRunTotalsFromMembership(payslips);

  await transaction.payRun.update({
    where: { id: payRunId },
    data: {
      employeeCount: totals.employeeCount,
      totalGross: new Prisma.Decimal(totals.totalGross),
      totalDeductions: new Prisma.Decimal(totals.totalDeductions),
      totalNet: new Prisma.Decimal(totals.totalNet),
      ...approvalDowngradeData(currentStatus),
    },
  });

  return totals;
}

function revalidatePayRunPaths(payRunId: string) {
  revalidatePath("/payroll");
  revalidatePath("/payroll/runs");
  revalidatePath(`/payroll/runs/${payRunId}`);
  revalidatePath(`/payroll/runs/${payRunId}/payslips`);
  revalidatePath(`/payroll/runs/${payRunId}/print`);
  revalidatePath("/me");
}

/**
 * If a run was APPROVED and this update changes included totals or
 * membership, drop it back to DRAFT and clear the stale approval —
 * mirrors the recalculation invalidation rule for any manual edit.
 */
function approvalDowngradeData(currentStatus: string) {
  if (currentStatus !== "APPROVED") {
    return {};
  }
  return {
    status: "DRAFT" as const,
    approvedAt: null,
    approvedById: null,
    approvalNote: null,
  };
}

/** employeeId → reason, for people whose contract ended before the period. */
async function loadEndedContractReasons(
  employeeIds: string[],
  period: { periodStart: Date; periodEnd: Date },
): Promise<Map<string, string>> {
  const contracts = await prisma.employmentContract.findMany({
    where: { employeeId: { in: employeeIds } },
    select: {
      employeeId: true,
      status: true,
      startDate: true,
      endDate: true,
      terminationDate: true,
    },
  });
  const byEmployee = new Map<string, typeof contracts>();
  for (const contract of contracts) {
    byEmployee.set(contract.employeeId, [
      ...(byEmployee.get(contract.employeeId) ?? []),
      contract,
    ]);
  }
  const reasons = new Map<string, string>();
  for (const [employeeId, rows] of byEmployee) {
    const reason = endedContractReason(rows, period);
    if (reason) {
      reasons.set(employeeId, reason);
    }
  }
  return reasons;
}

async function collectReadyEmployeeSnapshots(
  asOf: Date,
  periodStart?: Date,
  periodEnd?: Date,
  options?: {
    organizationId: string;
    payeeGroup?: "EMPLOYEE" | "BOARD" | "AGENT" | "CONTRACTOR";
    /** employeeId → reason: "No pay" months — payslip created EXCLUDED. */
    suspendedEmployees?: ReadonlyMap<string, string>;
  },
): Promise<
  | {
      ok: true;
      rows: PayRunEmployeeSnapshot[];
      suspendedRows: Array<{ row: PayRunEmployeeSnapshot; reason: string }>;
      /** Contract ended before the period: payslip created EXCLUDED. */
      endedRows: Array<{ row: PayRunEmployeeSnapshot; reason: string }>;
      /** Can't be paid for the period yet, so named instead of paid wrongly. */
      leftOut: LeftOutPerson[];
    }
  | { ok: false; message: string }
> {
  const readiness = await getPayrollReadiness({
    includeFileCompleteness: false,
    taxYearAsOf: false,
    ...(options?.payeeGroup
      ? { workforceCategories: [options.payeeGroup] }
      : {}),
  });
  const readyRows = readiness.rows.filter((row) => row.isReady);

  if (readyRows.length === 0) {
    const groupLabel = options?.payeeGroup
      ? ` in the ${options.payeeGroup.toLowerCase().replaceAll("_", " ")} group`
      : "";
    return {
      ok: false,
      message: `No payroll-ready people${groupLabel} to include. Complete payroll setup before creating a pay run.`,
    };
  }

  const snapshots: PayRunEmployeeSnapshot[] = [];
  const suspendedRows: Array<{ row: PayRunEmployeeSnapshot; reason: string }> =
    [];
  const endedRows: Array<{ row: PayRunEmployeeSnapshot; reason: string }> = [];
  const notReadyAtCalc: string[] = [];
  const endedReasons =
    periodStart && periodEnd
      ? await loadEndedContractReasons(
          readyRows.map((row) => row.employeeId),
          { periodStart, periodEnd },
        )
      : new Map<string, string>();

  const byEmployee = await buildEmployeePayRunSnapshots(readyRows.map((row) => ({ employeeId: row.employeeId })), asOf, { periodStart, periodEnd });

  for (const row of readyRows) {
    const snapshot = byEmployee.get(row.employeeId);

    const endedReason = endedReasons.get(row.employeeId);
    if (endedReason != null && snapshot) {
      // Nothing to pay this month: shown on the run as excluded, so one
      // person who has left never stops everyone else's pay.
      endedRows.push({ row: snapshot, reason: endedReason });
      continue;
    }

    const suspensionReason = options?.suspendedEmployees?.get(row.employeeId);
    if (suspensionReason != null) {
      // No pay this month: shown on the run as excluded (re-includable).
      // A suspended employee who cannot be calculated is simply left out —
      // they must never block the rest of the run.
      if (snapshot?.isReady) {
        suspendedRows.push({ row: snapshot, reason: suspensionReason });
      }
      continue;
    }

    if (!snapshot) {
      notReadyAtCalc.push(
        `${row.displayName} (${row.employeeNumber}): employee record not found.`,
      );
      continue;
    }

    // No salary or no contract for these days: a wait for them, not a fault
    // that should hold up everyone else's pay.
    if (!snapshot.isReady && waitsForContractOrSalary(snapshot.blockingIssues)) {
      continue;
    }

    if (!snapshot.isReady) {
      notReadyAtCalc.push(
        `${snapshot.employeeName} (${snapshot.employeeNumber}): ${
          snapshot.blockingIssues.join(" ") || "Not payroll-ready."
        }`,
      );
      continue;
    }

    snapshots.push(snapshot);
  }

  if (notReadyAtCalc.length > 0) {
    return {
      ok: false,
      message: formatBlockedEmployees(
        notReadyAtCalc,
        "Cannot include employees who are not payroll-ready:",
      ),
    };
  }

  if (snapshots.length === 0) {
    return {
      ok: false,
      message:
        endedRows.length > 0
          ? "Nobody in this group has a contract to be paid on for this month. Contracts that have ended need renewing first."
          : suspendedRows.length > 0
          ? "Everyone payroll-ready has payroll suspended for this month — there is no one to pay."
          : "No payroll-ready employees produced a valid payslip snapshot.",
    };
  }

  const onRun = [...snapshots, ...suspendedRows.map((s) => s.row), ...endedRows.map((s) => s.row)].map((row) => row.employeeId);
  const leftOut =
    periodStart && periodEnd && options?.payeeGroup
      ? await findLeftOutPeople({
          organizationId: options.organizationId,
          payeeGroup: options.payeeGroup,
          periodStart,
          periodEnd,
          onRun,
        })
      : [];
  return { ok: true, rows: snapshots, suspendedRows, endedRows, leftOut };
}

export async function createMonthlyPayPeriod(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const periodKey = textValue(formData, "periodKey");
  const payeeGroup = parsePayRunPayeeGroup(textValue(formData, "payeeGroup"));
  const bounds = buildMonthlyPeriodBounds(periodKey);
  const fieldErrors: Record<string, string> = {};

  if (!bounds) {
    fieldErrors.periodKey = "Enter a valid month as YYYY-MM.";
  }

  if (!payeeGroup) {
    fieldErrors.payeeGroup = "Select which group this pay run is for.";
  }

  if (Object.keys(fieldErrors).length > 0 || !bounds || !payeeGroup) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const existingPeriod = await prisma.payrollPeriod.findUnique({
    where: {
      organizationId_periodKey_frequency: {
        organizationId: organization.id,
        periodKey: bounds.periodKey,
        frequency: "MONTHLY",
      },
    },
    select: {
      id: true,
      name: true,
      payRuns: {
        where: {
          runKind: "REGULAR",
        },
        select: { id: true, runNumber: true, status: true, payeeGroup: true },
        take: 20,
      },
    },
  });

  // Legacy null payeeGroup = Employees. Backfill so later months are not blocked.
  const legacyNullRuns =
    existingPeriod?.payRuns.filter((run) => run.payeeGroup == null) ?? [];

  const conflictingRun = existingPeriod?.payRuns.find(
    (run) => effectivePayRunPayeeGroup(run.payeeGroup) === payeeGroup,
  );

  if (conflictingRun) {
    const groupLabel =
      payRunPayeeGroupLabel(payeeGroup)?.toLowerCase() ?? "group";
    return {
      status: "error",
      message: `A ${groupLabel} regular run already exists for ${existingPeriod!.name} (${conflictingRun.runNumber}). Open that run, or pick another payee group.`,
      fieldErrors: {
        payeeGroup: "This group already has a regular run for that month.",
      },
    };
  }

  const suspendedEmployees = await loadSuspendedEmployeesForPeriod({
    organizationId: organization.id,
    periodStart: bounds.periodStart,
    periodEnd: bounds.periodEnd,
  });

  const collected = await collectReadyEmployeeSnapshots(
    bounds.asOf,
    bounds.periodStart,
    bounds.periodEnd,
    { organizationId: organization.id, payeeGroup, suspendedEmployees },
  );

  if (!collected.ok) {
    return { status: "error", message: collected.message };
  }

  const totals = aggregatePayRunTotals(collected.rows);
  const notes = nullableText(formData, "notes");
  const metadata = await getAuditRequestMetadata(formData);

  let payRunId = "";

  try {
    payRunId = await prisma.$transaction(async (transaction) => {
      // Serialise run creation per period so two officers cannot both pass
      // the duplicate-group check above and create twin regular runs.
      await lockAdvisoryXact(
        transaction,
        "payroll-period",
        organization.id,
        bounds.periodKey,
      );
      const currentPeriod = await transaction.payrollPeriod.findUnique({
        where: {
          organizationId_periodKey_frequency: {
            organizationId: organization.id,
            periodKey: bounds.periodKey,
            frequency: "MONTHLY",
          },
        },
        select: {
          id: true,
          name: true,
          payRuns: {
            where: { runKind: "REGULAR" },
            select: { runNumber: true, payeeGroup: true },
          },
        },
      });
      const racedRun = currentPeriod?.payRuns.find(
        (run) => effectivePayRunPayeeGroup(run.payeeGroup) === payeeGroup,
      );
      if (racedRun) {
        throw new ConcurrentChangeError(
          `Someone else just created regular run ${racedRun.runNumber} for ${currentPeriod!.name}. Open that run instead.`,
        );
      }

      const period =
        currentPeriod ??
        (await transaction.payrollPeriod.create({
          data: {
            organizationId: organization.id,
            name: bounds.name,
            year: bounds.year,
            month: bounds.month,
            frequency: "MONTHLY",
            periodKey: bounds.periodKey,
            periodStart: bounds.periodStart,
            periodEnd: bounds.periodEnd,
            status: "OPEN",
            notes,
            createdById: actor.actor.userId,
          },
          select: { id: true, name: true },
        }));

      // If period already existed, keep its OPEN status for additional group runs.
      if (currentPeriod) {
        await transaction.payrollPeriod.updateMany({
          where: { id: currentPeriod.id, status: "CLOSED" },
          data: { status: "OPEN" },
        });

        if (legacyNullRuns.length > 0) {
          await transaction.payRun.updateMany({
            where: {
              id: { in: legacyNullRuns.map((run) => run.id) },
              payeeGroup: null,
            },
            data: { payeeGroup: LEGACY_REGULAR_PAYEE_GROUP },
          });
        }
      }

      const runNumber = await takePayRunNumber(
        transaction,
        organization.id,
      );

      const payRun = await transaction.payRun.create({
        data: {
          organizationId: organization.id,
          payrollPeriodId: period.id,
          runNumber,
          status: "DRAFT",
          runKind: "REGULAR",
          payeeGroup,
          currency: organization.defaultCurrency || "TTD",
          employeeCount: totals.employeeCount,
          totalGross: new Prisma.Decimal(totals.totalGross),
          totalDeductions: new Prisma.Decimal(totals.totalDeductions),
          totalNet: new Prisma.Decimal(totals.totalNet),
          notes,
          createdById: actor.actor.userId,
        },
      });

      await transaction.payslip.createMany({
        data: collected.rows.map((row) =>
          toPayslipCreateData({
            organizationId: organization.id,
            payRunId: payRun.id,
            payrollPeriodId: period.id,
            row,
            status: "DRAFT",
          }),
        ),
      });

      const excludedRows = [
        ...collected.suspendedRows.map(({ row, reason }) => ({
          row,
          exclusionReason: suspensionExclusionReason(reason),
        })),
        ...collected.endedRows.map(({ row, reason }) => ({
          row,
          exclusionReason: reason,
        })),
      ];
      if (excludedRows.length > 0) {
        const excludedAt = new Date();
        await transaction.payslip.createMany({
          data: excludedRows.map(({ row, exclusionReason }) => ({
            ...toPayslipCreateData({
              organizationId: organization.id,
              payRunId: payRun.id,
              payrollPeriodId: period.id,
              row,
              status: "DRAFT",
            }),
            status: "EXCLUDED" as const,
            excludedAt,
            excludedByUserId: actor.actor.userId,
            exclusionReason,
          })),
        });
      }

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "payroll",
          action: "CREATE",
          entityType: "PayRun",
          entityId: payRun.id,
          description: `Created draft ${payRunPayeeGroupLabel(payeeGroup)?.toLowerCase() ?? "pay"} run ${runNumber} for ${bounds.name} with ${totals.employeeCount} people${
            collected.suspendedRows.length > 0
              ? ` (${collected.suspendedRows.length} excluded — payroll suspended)`
              : ""
          }${
            collected.endedRows.length > 0
              ? ` (left out, contract ended: ${collected.endedRows
                  .map(({ row }) => `${row.employeeName} (${row.employeeNumber})`)
                  .join(", ")})`
              : ""
          }${
            collected.leftOut.length > 0
              ? ` (not on it: ${collected.leftOut
                  .map((person) => `${person.name} (${person.number}), ${person.reason.replace(/\.$/, "")}`)
                  .join("; ")})`
              : ""
          }.`,
          newValues: {
            runNumber,
            leftOutCount: collected.leftOut.length,
            suspendedExcludedCount: collected.suspendedRows.length,
            endedContractExcludedCount: collected.endedRows.length,
            periodKey: bounds.periodKey,
            payeeGroup,
            employeeCount: totals.employeeCount,
            totalNet: totals.totalNet,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      return payRun.id;
    });
  } catch (error) {
    console.error("createMonthlyPayPeriod failed:", error);
    return {
      status: "error",
      message: concurrencyAwareErrorMessage(
        error,
        "Could not create the payroll period.",
      ),
    };
  }

  // Final pay already approved for this month goes straight onto the new run.
  await putApprovedFinalPaysOn(payRunId);

  const createdRun = await prisma.payRun.findUnique({
    where: { id: payRunId },
    select: { runNumber: true },
  });
  if (createdRun) {
    await notifyPayRunReadyForReview({
      organizationId: organization.id,
      payRunId,
      runNumber: createdRun.runNumber,
      periodName: bounds.name,
      actorUserId: actor.actor.userId,
      reason: "created",
    });
  }

  revalidatePath("/payroll");
  revalidatePath("/payroll/runs");
  redirect(`/payroll/runs/${payRunId}`);
}

/**
 * Create a CORRECTION or OFF_CYCLE draft on an already-posted period.
 * Does not modify the source posted run — new run with its own payslips.
 */
export async function createSupplementalPayRun(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const sourcePayRunId = textValue(formData, "sourcePayRunId");
  const runKindRaw = textValue(formData, "runKind").toUpperCase();
  const notes = nullableText(formData, "notes");
  const employeeIds = formData
    .getAll("employeeIds")
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean);

  const fieldErrors: Record<string, string> = {};

  if (runKindRaw !== "CORRECTION" && runKindRaw !== "OFF_CYCLE") {
    fieldErrors.runKind = "Choose Correction or Off-cycle.";
  }

  if (employeeIds.length === 0) {
    fieldErrors.employeeIds = "Select at least one employee.";
  }

  if (!sourcePayRunId) {
    fieldErrors.sourcePayRunId = "Source pay run is required.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const runKind = runKindRaw as "CORRECTION" | "OFF_CYCLE";
  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const created = await createSupplementalRun({
    organization,
    actorUserId: actor.actor.userId,
    audit: await getAuditRequestMetadata(formData),
    sourcePayRunId,
    runKind,
    employeeIds,
    notes,
  });
  if (!created.ok) {
    return { status: "error", message: created.message };
  }

  revalidatePath("/payroll");
  revalidatePath("/payroll/runs");
  revalidatePath(`/payroll/runs/${sourcePayRunId}`);
  redirect(`/payroll/runs/${created.payRunId}`);
}

export async function excludePayslipFromPayRun(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  const payslipId = textValue(formData, "payslipId");
  const reason = normalizeExclusionReason(
    textValue(formData, "exclusionReason"),
  );

  if (!payRunId || !payslipId) {
    return { status: "error", message: "Pay run and payslip are required." };
  }

  if (!reason) {
    return {
      status: "error",
      message: "Enter a reason for excluding this employee.",
      fieldErrors: { exclusionReason: "Reason is required." },
    };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const payRun = await prisma.payRun.findFirst({
    where: { id: payRunId, organizationId: organization.id },
    include: {
      payslips: {
        select: {
          id: true,
          status: true,
          employeeId: true,
          employeeNumber: true,
          employeeName: true,
          grossPay: true,
          totalDeductions: true,
          netPay: true,
        },
      },
    },
  });

  if (!payRun) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  if (!isPayRunEditable(payRun.status)) {
    return {
      status: "error",
      message:
        payRun.status === "APPROVED"
          ? "This paysheet is approved. Calculate all employees to unlock and return it to draft before excluding anyone."
          : "Employees can only be excluded from draft pay runs.",
    };
  }

  const payslip = payRun.payslips.find((row) => row.id === payslipId);

  if (!payslip) {
    return { status: "error", message: "We couldn't find this payslip on this pay run. It may have been removed — refresh the page." };
  }

  if (payslip.status === "EXCLUDED") {
    return {
      status: "error",
      message: "This employee is already excluded from the pay run.",
    };
  }

  if (payslip.status !== "DRAFT") {
    return {
      status: "error",
      message: "This payslip can't be left out because the pay run is no longer a draft.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const excludedAt = new Date();

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.payslip.update({
        where: { id: payslip.id },
        data: {
          status: "EXCLUDED",
          excludedAt,
          excludedByUserId: actor.actor.userId,
          exclusionReason: reason,
        },
      });

      const refreshed = payRun.payslips.map((row) =>
        row.id === payslip.id
          ? { ...row, status: "EXCLUDED" as const }
          : row,
      );
      const totals = await applyPayRunTotals(
        transaction,
        payRun.id,
        refreshed,
        payRun.status,
      );

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "Payslip",
          entityId: payslip.id,
          description: `Excluded ${payslip.employeeName} (${payslip.employeeNumber}) from pay run ${payRun.runNumber}: ${reason}`,
          oldValues: { status: "DRAFT", exclusionReason: null },
          newValues: {
            status: "EXCLUDED",
            exclusionReason: reason,
            excludedAt: excludedAt.toISOString(),
            payRunId: payRun.id,
            employeeCount: totals.employeeCount,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    console.error("excludePayslipFromPayRun failed:", error);
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not exclude the employee.",
    };
  }

  revalidatePayRunPaths(payRun.id);

  const gratuities = await prisma.employeeGratuitySettlement.count({
    where: { payRunId: payRun.id, employeeId: payslip.employeeId, status: "SCHEDULED" },
  });
  return {
    status: "success",
    message: `${payslip.employeeName} excluded from this pay run.${gratuities > 0 ? ` ${LEFT_OUT_GRATUITY}` : ""}`,
  };
}

export async function reincludePayslipInPayRun(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  const payslipId = textValue(formData, "payslipId");

  if (!payRunId || !payslipId) {
    return { status: "error", message: "Pay run and payslip are required." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const payRun = await prisma.payRun.findFirst({
    where: { id: payRunId, organizationId: organization.id },
    include: {
      payslips: {
        select: {
          id: true,
          status: true,
          employeeNumber: true,
          employeeName: true,
          exclusionReason: true,
          grossPay: true,
          totalDeductions: true,
          netPay: true,
        },
      },
    },
  });

  if (!payRun) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  if (!isPayRunEditable(payRun.status)) {
    return {
      status: "error",
      message:
        payRun.status === "APPROVED"
          ? "This paysheet is approved. Calculate all employees to unlock and return it to draft before re-including anyone."
          : "Employees can only be re-included on draft pay runs.",
    };
  }

  const payslip = payRun.payslips.find((row) => row.id === payslipId);

  if (!payslip) {
    return { status: "error", message: "We couldn't find this payslip on this pay run. It may have been removed — refresh the page." };
  }

  if (payslip.status !== "EXCLUDED") {
    return {
      status: "error",
      message: "This employee is not excluded from the pay run.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.payslip.update({
        where: { id: payslip.id },
        data: {
          status: "DRAFT",
          excludedAt: null,
          excludedByUserId: null,
          exclusionReason: null,
        },
      });

      const refreshed = payRun.payslips.map((row) =>
        row.id === payslip.id ? { ...row, status: "DRAFT" as const } : row,
      );
      const totals = await applyPayRunTotals(
        transaction,
        payRun.id,
        refreshed,
        payRun.status,
      );

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "Payslip",
          entityId: payslip.id,
          description: `Re-included ${payslip.employeeName} (${payslip.employeeNumber}) on pay run ${payRun.runNumber}.`,
          oldValues: {
            status: "EXCLUDED",
            exclusionReason: payslip.exclusionReason,
          },
          newValues: {
            status: "DRAFT",
            exclusionReason: null,
            payRunId: payRun.id,
            employeeCount: totals.employeeCount,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    console.error("reincludePayslipInPayRun failed:", error);
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not re-include the employee.",
    };
  }

  revalidatePayRunPaths(payRun.id);

  return {
    status: "success",
    message: `${payslip.employeeName} re-included in this pay run.`,
  };
}

async function recalculateDraftPayslipWithLineItems(input: {
  payRunId: string;
  payslipId: string;
  organizationId: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const payRun = await prisma.payRun.findFirst({
    where: { id: input.payRunId, organizationId: input.organizationId },
    include: {
      payrollPeriod: {
        select: { periodStart: true, periodEnd: true },
      },
      payslips: {
        select: {
          id: true,
          status: true,
          employeeId: true,
          grossPay: true,
          totalDeductions: true,
          netPay: true,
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
      },
    },
  });

  if (!payRun || !isPayRunEditable(payRun.status)) {
    return {
      ok: false,
      message:
        payRun?.status === "APPROVED"
          ? "This paysheet is approved. Calculate all employees to unlock before editing line items."
          : "Only draft pay runs can be updated.",
    };
  }

  const payslip = payRun.payslips.find((row) => row.id === input.payslipId);

  if (!payslip || payslip.status !== "DRAFT") {
    return { ok: false, message: "This payslip can't be changed because it is left out of the run or the run is no longer a draft." };
  }

  const rebuilt = await rebuildDraftPayslipFromLineItems({
    payRun: {
      id: payRun.id,
      organizationId: payRun.organizationId,
      status: payRun.status,
      runKind: payRun.runKind,
      payrollPeriod: payRun.payrollPeriod,
    },
    payslip,
    siblingPayslips: payRun.payslips,
  });

  if (!rebuilt.ok) {
    return rebuilt;
  }

  return { ok: true };
}

export async function addPayrollLineItem(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  const payslipId = textValue(formData, "payslipId");
  const lineTypeRaw = textValue(formData, "lineType").toUpperCase();
  const amount = moneyValue(formData, "amount");
  const label = textValue(formData, "label");
  const notes = nullableText(formData, "notes");
  const fieldErrors: Record<string, string> = {};

  if (!payRunId || !payslipId) {
    fieldErrors.payRunId = "Pay run and payslip are required.";
  }
  if (lineTypeRaw !== "EARNING" && lineTypeRaw !== "DEDUCTION") {
    fieldErrors.lineType = "Choose earning or deduction.";
  }
  if (!label) {
    fieldErrors.label = "Label is required.";
  }
  if (amount == null || amount === 0) {
    fieldErrors.amount = "Enter a non-zero amount.";
  }

  const lineType =
    lineTypeRaw === "EARNING" || lineTypeRaw === "DEDUCTION"
      ? lineTypeRaw
      : null;
  const code = lineType
    ? normalizeLineItemCode(textValue(formData, "code"), lineType)
    : null;

  if (
    code === "CORRECTION_EARNING" ||
    code === "CORRECTION_DEDUCTION"
  ) {
    if (!notes) {
      fieldErrors.notes = "Reason is required for correction adjustments.";
    }
  }

  if (
    !notes &&
    (label.toLowerCase().includes("overpayment recovery") ||
      label.toLowerCase().includes("salary adjustment"))
  ) {
    fieldErrors.notes = "Reason is required for salary / overpayment adjustments.";
  }

  if (Object.keys(fieldErrors).length > 0 || amount == null || !lineType || !code) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const isTaxable =
    lineType === "EARNING" ? textValue(formData, "isTaxable") === "on" : false;

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const payRun = await prisma.payRun.findFirst({
    where: { id: payRunId, organizationId: organization.id },
    include: {
      payslips: {
        where: { id: payslipId },
        select: { id: true, employeeId: true, employeeName: true, status: true },
      },
    },
  });

  if (
    !payRun ||
    !isPayRunEditable(payRun.status) ||
    payRun.payslips.length === 0
  ) {
    return {
      status: "error",
      message:
        payRun?.status === "APPROVED"
          ? "This paysheet is approved. Calculate all employees to unlock before adding line items."
          : "Lines can only be added while the pay run is a draft and this person is included in it.",
    };
  }

  const payslip = payRun.payslips[0];
  if (payslip.status !== "DRAFT") {
    return {
      status: "error",
      message: "Lines can only be added while the pay run is a draft and this person is included in it.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  let lineItemId = "";

  try {
    const line = await prisma.payrollLineItem.create({
      data: {
        organizationId: payRun.organizationId,
        payRunId: payRun.id,
        payslipId: payslip.id,
        employeeId: payslip.employeeId,
        lineType,
        code,
        label,
        amount: new Prisma.Decimal(amount),
        isTaxable,
        notes,
        createdById: actor.actor.userId,
      },
    });
    lineItemId = line.id;

    const recalculated = await recalculateDraftPayslipWithLineItems({
      payRunId: payRun.id,
      payslipId: payslip.id,
      organizationId: organization.id,
    });

    if (!recalculated.ok) {
      await prisma.payrollLineItem.delete({ where: { id: line.id } });
      return { status: "error", message: recalculated.message };
    }

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "payroll",
        action: "CREATE",
        entityType: "PayrollLineItem",
        entityId: line.id,
        description: `Added ${lineType.toLowerCase()} line ${label} (${amount.toFixed(2)}) for ${payslip.employeeName} on draft pay run ${payRun.runNumber}.`,
        newValues: {
          payRunId: payRun.id,
          payslipId: payslip.id,
          lineType,
          code,
          label,
          amount,
          isTaxable,
          notes,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  } catch (error) {
    console.error("addPayrollLineItem failed:", error);
    if (lineItemId) {
      await prisma.payrollLineItem.deleteMany({ where: { id: lineItemId } });
    }
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not add the payroll line item.",
    };
  }

  revalidatePayRunPaths(payRun.id);
  const successMessage =
    code === "CORRECTION_EARNING" || code === "CORRECTION_DEDUCTION"
      ? "Adjustment added and payslip recalculated."
      : "Payroll line item added.";
  return { status: "success", message: successMessage };
}

/**
 * Upsert draft Adjustments grid amounts (period salary override, OT / bonus /
 * commission, additional deduction) across included draft payslips without
 * recalculating. Caller should Calculate all afterward.
 *
 * Salary is period-only: stored as OTHER_EARNING delta vs payslip.baseSalary.
 * Additional deduction maps to OTHER_DEDUCTION. Contract master is unchanged.
 */
export async function saveBulkVariableEarnings(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const payRun = await prisma.payRun.findFirst({
    where: { id: payRunId, organizationId: organization.id },
    include: {
      payslips: {
        where: { status: "DRAFT" },
        select: {
          id: true,
          employeeId: true,
          employeeName: true,
          baseSalary: true,
          lineItems: {
            where: {
              OR: [
                {
                  code: {
                    in: ["OVERTIME", "BONUS", "COMMISSION"],
                  },
                },
                {
                  code: "OTHER_EARNING",
                  label: PERIOD_SALARY_OVERRIDE_LABEL,
                },
                {
                  code: "OTHER_DEDUCTION",
                  label: ADDITIONAL_DEDUCTION_LABEL,
                },
              ],
            },
            select: {
              id: true,
              code: true,
              label: true,
              notes: true,
              amount: true,
              lineType: true,
            },
          },
        },
      },
    },
  });

  if (!payRun || !isPayRunEditable(payRun.status)) {
    return {
      status: "error",
      message:
        payRun?.status === "APPROVED"
          ? "This paysheet is approved. Calculate all employees to unlock before editing adjustments."
          : "Adjustments can only be edited on a draft pay run.",
    };
  }

  if (payRun.runKind !== "REGULAR") {
    return {
      status: "error",
      message:
        "Bulk adjustments are for regular pay runs. Use per-payslip line items on correction / off-cycle runs.",
    };
  }

  const payslipById = new Map(payRun.payslips.map((slip) => [slip.id, slip]));
  type Change = {
    payslipId: string;
    employeeName: string;
    gridCode: string;
    lineType: "EARNING" | "DEDUCTION";
    code: "OVERTIME" | "BONUS" | "COMMISSION" | "OTHER_EARNING" | "OTHER_DEDUCTION";
    label: string;
    notes: string | null;
    isTaxable: boolean;
    amount: number | null;
    existingId: string | null;
  };
  const changes: Change[] = [];

  for (const [key, rawValue] of formData.entries()) {
    if (typeof rawValue !== "string") continue;
    const parsed = parseDraftAdjustmentFieldName(key);
    if (!parsed) continue;

    const { code: gridCode, payslipId } = parsed;
    const slip = payslipById.get(payslipId);
    if (!slip) continue;

    const trimmed = rawValue.trim();
    const contractBase = roundToCents(Number(slip.baseSalary.toString()));

    if (gridCode === "SALARY") {
      let desired: number | null = null;
      if (trimmed !== "") {
        const parsedAmount = Number(trimmed);
        if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
          return {
            status: "error",
            message: `Invalid period salary for ${slip.employeeName}.`,
          };
        }
        desired = roundToCents(parsedAmount);
      }

      const amount = periodSalaryOverrideDelta(contractBase, desired);
      const existing =
        slip.lineItems.find((line) => isDraftPeriodSalaryOverrideLine(line)) ??
        null;
      const existingAmount = existing
        ? roundToCents(Number(existing.amount.toString()))
        : null;

      if (amount == null && !existing) continue;
      if (
        amount != null &&
        existing &&
        existingAmount != null &&
        amount === existingAmount
      ) {
        continue;
      }

      changes.push({
        payslipId: slip.id,
        employeeName: slip.employeeName,
        gridCode,
        lineType: "EARNING",
        code: "OTHER_EARNING",
        label: PERIOD_SALARY_OVERRIDE_LABEL,
        notes: PERIOD_SALARY_OVERRIDE_NOTES,
        isTaxable: true,
        amount,
        existingId: existing?.id ?? null,
      });
      continue;
    }

    if (gridCode === "ADDITIONAL_DEDUCTION") {
      let amount: number | null = null;
      if (trimmed !== "") {
        const parsedAmount = Number(trimmed);
        if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
          return {
            status: "error",
            message: `Invalid additional deduction for ${slip.employeeName}.`,
          };
        }
        amount = roundToCents(parsedAmount);
        if (amount === 0) amount = null;
      }

      const existing =
        slip.lineItems.find((line) => isDraftAdditionalDeductionLine(line)) ??
        null;
      const existingAmount = existing
        ? roundToCents(Number(existing.amount.toString()))
        : null;

      if (amount == null && !existing) continue;
      if (
        amount != null &&
        existing &&
        existingAmount != null &&
        amount === existingAmount
      ) {
        continue;
      }

      changes.push({
        payslipId: slip.id,
        employeeName: slip.employeeName,
        gridCode,
        lineType: "DEDUCTION",
        code: "OTHER_DEDUCTION",
        label: ADDITIONAL_DEDUCTION_LABEL,
        notes: ADDITIONAL_DEDUCTION_NOTES,
        isTaxable: false,
        amount,
        existingId: existing?.id ?? null,
      });
      continue;
    }

    if (!isDraftVariableEarningCode(gridCode)) continue;

    let amount: number | null = null;
    if (trimmed !== "") {
      const parsedAmount = Number(trimmed);
      if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
        return {
          status: "error",
          message: `Invalid ${DRAFT_VARIABLE_EARNING_LABELS[gridCode].toLowerCase()} amount for ${slip.employeeName}.`,
        };
      }
      amount = roundToCents(parsedAmount);
      if (amount === 0) amount = null;
    }

    const existing = slip.lineItems.find((line) => line.code === gridCode);
    const existingAmount = existing
      ? roundToCents(Number(existing.amount.toString()))
      : null;

    if (amount == null && !existing) continue;
    if (
      amount != null &&
      existing &&
      existingAmount != null &&
      amount === existingAmount
    ) {
      continue;
    }

    changes.push({
      payslipId: slip.id,
      employeeName: slip.employeeName,
      gridCode,
      lineType: "EARNING",
      code: gridCode,
      label: DRAFT_VARIABLE_EARNING_LABELS[gridCode],
      notes: null,
      isTaxable: true,
      amount,
      existingId: existing?.id ?? null,
    });
  }

  if (changes.length === 0) {
    return {
      status: "success",
      message: "No adjustment changes to save.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      for (const change of changes) {
        if (change.amount == null) {
          if (change.existingId) {
            await tx.payrollLineItem.delete({
              where: { id: change.existingId },
            });
          }
          continue;
        }

        if (change.existingId) {
          await tx.payrollLineItem.update({
            where: { id: change.existingId },
            data: {
              amount: new Prisma.Decimal(change.amount),
              label: change.label,
              notes: change.notes,
              isTaxable: change.isTaxable,
              lineType: change.lineType,
              code: change.code,
            },
          });
        } else {
          await tx.payrollLineItem.create({
            data: {
              organizationId: payRun.organizationId,
              payRunId: payRun.id,
              payslipId: change.payslipId,
              employeeId:
                payslipById.get(change.payslipId)?.employeeId ?? "",
              lineType: change.lineType,
              code: change.code,
              label: change.label,
              amount: new Prisma.Decimal(change.amount),
              isTaxable: change.isTaxable,
              notes: change.notes,
              createdById: actor.actor.userId,
            },
          });
        }
      }

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "PayRun",
          entityId: payRun.id,
          description: `Updated draft adjustments (${changes.length} change${
            changes.length === 1 ? "" : "s"
          }) on draft pay run ${payRun.runNumber}. Calculate all to apply.`,
          newValues: {
            payRunId: payRun.id,
            changeCount: changes.length,
            changes: changes.map((change) => ({
              payslipId: change.payslipId,
              gridCode: change.gridCode,
              code: change.code,
              amount: change.amount,
            })),
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    console.error("saveBulkVariableEarnings failed:", error);
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not save adjustments.",
    };
  }

  revalidatePayRunPaths(payRun.id);
  return {
    status: "success",
    message: `Saved ${changes.length} adjustment change${
      changes.length === 1 ? "" : "s"
    }. Calculate all to apply to payslips.`,
  };
}

export async function deletePayrollLineItem(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  const lineItemId = textValue(formData, "lineItemId");

  if (!payRunId || !lineItemId) {
    return { status: "error", message: "Pay run and line item are required." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const line = await prisma.payrollLineItem.findFirst({
    where: {
      id: lineItemId,
      organizationId: organization.id,
      payRunId,
    },
    include: {
      payRun: { select: { id: true, runNumber: true, status: true } },
      payslip: { select: { id: true, employeeName: true } },
    },
  });

  if (
    !line ||
    line.payRunId !== payRunId ||
    !isPayRunEditable(line.payRun.status)
  ) {
    return {
      status: "error",
      message:
        line?.payRun.status === "APPROVED"
          ? "This paysheet is approved. Calculate all employees to unlock before removing line items."
          : "Line items can only be removed from draft pay runs.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  // Gratuity and its tax come off together, and the gratuity comes off the run with them.
  if (line.code === "GRATUITY" || line.code === "GRATUITY_TAX") {
    const onRun = await prisma.employeeGratuitySettlement.findMany({
      where: { organizationId: organization.id, payRunId, employeeId: line.employeeId, status: "SCHEDULED" },
      select: { id: true },
    });
    if (line.code === "GRATUITY_TAX") {
      const gross = await prisma.payrollLineItem.count({ where: { payslipId: line.payslipId, code: "GRATUITY" } });
      if (gross > 0) return { status: "error", message: gratuityTaxHeld(onRun.length > 0) };
    } else if (onRun.length > 0) {
      let payslipRemoved = false;
      try {
        for (const { id } of onRun) {
          const released = await releaseGratuity({
            settlementId: id,
            organizationId: organization.id,
            actorUserId: actor.actor.userId,
            reason: "Its line was removed from the pay run.",
            to: "unschedule",
            metadata,
          });
          if (!released.ok) return { status: "error", message: released.message };
          payslipRemoved ||= released.payslipRemoved;
        }
      } catch (error) {
        console.error("deletePayrollLineItem (gratuity) failed:", error);
        return { status: "error", message: concurrencyAwareErrorMessage(error, "Could not take the gratuity off this pay run. Nothing was changed.") };
      }
      revalidatePayRunPaths(payRunId);
      revalidatePath("/payroll/gratuity");
      revalidatePath(`/people/employees/${line.employeeId}`);
      return {
        status: "success",
        message: `Gratuity taken off this pay run, with any tax on it. It is still approved, so you can add it to a pay run again from the Gratuity page.${
          payslipRemoved ? ` ${line.payslip.employeeName} had nothing else on this run, so their payslip came off too.` : ""
        }`,
      };
    }
  }

  try {
    await prisma.payrollLineItem.delete({ where: { id: line.id } });
    // An expense claim paid by this line goes back to "waiting for payroll".
    await prisma.expenseClaim.updateMany({
      where: { payrollLineItemId: line.id, status: "IN_PAY_RUN" },
      data: { status: "APPROVED", payRunId: null, payrollLineItemId: null },
    });
    const recalculated = await recalculateDraftPayslipWithLineItems({
      payRunId: line.payRunId,
      payslipId: line.payslipId,
      organizationId: organization.id,
    });

    if (!recalculated.ok) {
      return { status: "error", message: recalculated.message };
    }

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "payroll",
        action: "DELETE",
        entityType: "PayrollLineItem",
        entityId: line.id,
        description: `Removed payroll line ${line.label} from ${line.payslip.employeeName} on draft pay run ${line.payRun.runNumber}.`,
        oldValues: {
          payRunId: line.payRunId,
          payslipId: line.payslipId,
          lineType: line.lineType,
          code: line.code,
          label: line.label,
          amount: line.amount.toString(),
          isTaxable: line.isTaxable,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  } catch (error) {
    console.error("deletePayrollLineItem failed:", error);
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not remove the payroll line item.",
    };
  }

  revalidatePayRunPaths(line.payRunId);
  return { status: "success", message: "Payroll line item removed." };
}

/**
 * Change a line item on a draft payslip (label, amount, taxable, reason)
 * instead of removing and adding it again. Same checks as adding one; the
 * payslip is recalculated, and put back as it was if that fails.
 */
export async function updatePayrollLineItem(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  const lineItemId = textValue(formData, "lineItemId");
  const amount = moneyValue(formData, "amount");
  const label = textValue(formData, "label");
  const notes = nullableText(formData, "notes");
  const fieldErrors: Record<string, string> = {};

  if (!payRunId || !lineItemId) {
    return { status: "error", message: "Pay run and line item are required." };
  }
  if (!label) {
    fieldErrors.label = "Label is required.";
  }
  if (amount == null || amount === 0) {
    fieldErrors.amount = "Enter a non-zero amount.";
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const line = await prisma.payrollLineItem.findFirst({
    where: { id: lineItemId, organizationId: organization.id, payRunId },
    include: {
      payRun: { select: { id: true, runNumber: true, status: true } },
      payslip: { select: { id: true, employeeName: true, status: true } },
    },
  });

  if (!line || !isPayRunEditable(line.payRun.status)) {
    return {
      status: "error",
      message:
        line?.payRun.status === "APPROVED"
          ? "This paysheet is approved. Calculate all employees to unlock before editing line items."
          : "Line items can only be edited on draft pay runs.",
    };
  }
  if (line.payslip.status !== "DRAFT") {
    return {
      status: "error",
      message: "Lines can only be changed while the pay run is a draft and this person is included in it.",
    };
  }
  if (isAutoGeneratedCorrectionLine(line.notes)) {
    return {
      status: "error",
      message: "This line is worked out automatically and refreshed when you calculate. It cannot be edited.",
    };
  }
  if (line.code === "GRATUITY" || line.code === "GRATUITY_TAX") {
    return {
      status: "error",
      message: "Gratuity lines come from the gratuity settlement. Change the settlement instead.",
    };
  }
  const paysExpenseClaim = await prisma.expenseClaim.count({
    where: { payrollLineItemId: line.id },
  });
  if (paysExpenseClaim > 0) {
    return {
      status: "error",
      message: "This line pays an expense claim, so its amount follows the claim. Remove it here and correct the claim instead.",
    };
  }

  if (
    (line.code === "CORRECTION_EARNING" || line.code === "CORRECTION_DEDUCTION") &&
    !notes
  ) {
    fieldErrors.notes = "Reason is required for correction adjustments.";
  }
  if (
    !notes &&
    (label.toLowerCase().includes("overpayment recovery") ||
      label.toLowerCase().includes("salary adjustment"))
  ) {
    fieldErrors.notes = "Reason is required for salary / overpayment adjustments.";
  }

  if (Object.keys(fieldErrors).length > 0 || amount == null) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const isTaxable =
    line.lineType === "EARNING" ? textValue(formData, "isTaxable") === "on" : false;
  const before = {
    label: line.label,
    amount: line.amount,
    isTaxable: line.isTaxable,
    notes: line.notes,
  };

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.payrollLineItem.update({
      where: { id: line.id },
      data: {
        label,
        amount: new Prisma.Decimal(amount),
        isTaxable,
        notes,
      },
    });

    const recalculated = await recalculateDraftPayslipWithLineItems({
      payRunId: line.payRunId,
      payslipId: line.payslipId,
      organizationId: organization.id,
    });

    if (!recalculated.ok) {
      await prisma.payrollLineItem.update({
        where: { id: line.id },
        data: before,
      });
      return { status: "error", message: recalculated.message };
    }

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId: organization.id,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "PayrollLineItem",
        entityId: line.id,
        description: `Edited ${line.lineType.toLowerCase()} line ${label} for ${line.payslip.employeeName} on draft pay run ${line.payRun.runNumber}.`,
        oldValues: {
          label: before.label,
          amount: before.amount.toString(),
          isTaxable: before.isTaxable,
          notes: before.notes,
        },
        newValues: { label, amount, isTaxable, notes },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  } catch (error) {
    console.error("updatePayrollLineItem failed:", error);
    return {
      status: "error",
      message: "Could not save the change to that line. Try again.",
    };
  }

  revalidatePayRunPaths(line.payRunId);
  return { status: "success", message: "Line item updated and payslip recalculated." };
}

export async function recalculateDraftPayRun(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");

  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  // Pay engine step 2: hold while a background job is changing the figures.
  const busy = await payRunBusyReason({ organizationId: organization.id, payRunId });
  if (busy) {
    return { status: "error", message: busy };
  }

  const payRun = await prisma.payRun.findUnique({
    where: { id: payRunId, organizationId: organization.id },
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
        select: {
          id: true,
          status: true,
          employeeId: true,
          employeeNumber: true,
          employeeName: true,
          exclusionReason: true,
          excludedAt: true,
          excludedByUserId: true,
          grossPay: true,
          totalDeductions: true,
          netPay: true,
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
      },
    },
  });

  if (!payRun) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  if (!canRecalculatePayRun(payRun.status)) {
    return {
      status: "error",
      message: "This pay run has already been posted, so it can't be worked out again.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const hadApproval = Boolean(payRun.approvedAt);
  const result = await recalculateDraftPayRunCore({
    payRun,
    actorUserId: actor.actor.userId,
    metadata,
    reason: "manual",
  });

  if (!result.ok) {
    return { status: "error", message: result.message };
  }

  revalidatePayRunPaths(payRun.id);

  if (hadApproval) {
    await notifyPayRunReadyForReview({
      organizationId: organization.id,
      payRunId: payRun.id,
      runNumber: payRun.runNumber,
      periodName: payRun.payrollPeriod.name,
      actorUserId: actor.actor.userId,
      reason: "approval_cleared",
    });
  } else {
    await notifyPayRunCalculated({
      organizationId: organization.id,
      payRunId: payRun.id,
      runNumber: payRun.runNumber,
      periodName: payRun.payrollPeriod.name,
      actorUserId: actor.actor.userId,
    });
  }

  return {
    status: "success",
    message: `Calculated ${result.employeeCount} included employee${
      result.employeeCount === 1 ? "" : "s"
    } and saved the draft paysheet.${
      hadApproval ? " Prior approval was cleared — approve again before posting." : ""
    }${
      result.excludedCount > 0
        ? ` ${result.excludedCount} excluded left unchanged.`
        : ""
    }`,
  };
}

export async function approveDraftPayRun(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.pay_runs.approve", "payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  // Who may approve (and maker-checker) comes from Settings → Approval
  // policies; checked below once the pay run is loaded.

  // Step-up: approving a pay run needs MFA within the last 15 minutes.
  const stepUp = await requireRecentMfa();
  if (!stepUp.ok) {
    return { status: "error", message: stepUp.message };
  }

  const payRunId = textValue(formData, "payRunId");
  const approvalNote = nullableText(formData, "approvalNote");

  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  // Pay engine step 2: hold while a background job is changing the figures.
  const busy = await payRunBusyReason({ organizationId: organization.id, payRunId });
  if (busy) {
    return { status: "error", message: busy };
  }

  const payRun = await prisma.payRun.findUnique({
    where: { id: payRunId, organizationId: organization.id },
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
        select: {
          id: true,
          status: true,
          employeeId: true,
          employeeNumber: true,
          employeeName: true,
          exclusionReason: true,
          excludedAt: true,
          excludedByUserId: true,
          grossPay: true,
          totalDeductions: true,
          netPay: true,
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
      },
    },
  });

  if (!payRun) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  const approver = await checkPayrollApprover({
    organizationId: organization.id,
    processKey: "payroll:run",
    actor: { userId: actor.actor.userId, employeeId: actor.actor.employeeId, permissions: actor.actor.permissions },
    preparerUserIds: await payRunPreparers(payRun),
  });
  if (!approver.ok) {
    return { status: "error", message: approver.message };
  }

  if (!canApprovePayRun(payRun.status)) {
    return {
      status: "error",
      message:
        payRun.status === "APPROVED"
          ? "This paysheet is already approved. Post it, or calculate all employees to unlock and revise."
          : "Only draft pay runs can be approved.",
    };
  }

  const included = filterIncludedPayRunRows(payRun.payslips);
  if (included.length === 0) {
    return {
      status: "error",
      message: "This pay run has nobody in it yet. Add at least one employee before you approve it.",
    };
  }

  // The creator is one of the preparers, so checkPayrollApprover (the
  // Approval policy's two-person rule) already refused them above.

  // Optional Registry check: pay items marked "needs an approved Registry
  // reference" (none by default) must have one before approval.
  const registryGaps = await findRegistryApprovalGaps(prisma, {
    organizationId: organization.id,
    payRunId: payRun.id,
    employeeIds: included.map((row) => row.employeeId),
    periodStart: payRun.payrollPeriod.periodStart,
    periodEnd: payRun.payrollPeriod.periodEnd,
  });
  if (registryGaps.length > 0) {
    return { status: "error", message: describeRegistryApprovalGaps(registryGaps) };
  }

  const metadata = await getAuditRequestMetadata(formData);

  // Fresh calculation is the paysheet save — approve locks those figures.
  const recalc = await recalculateDraftPayRunCore({
    payRun,
    actorUserId: actor.actor.userId,
    metadata,
    reason: "approval",
    clearApproval: true,
  });

  if (!recalc.ok) {
    return {
      status: "error",
      message: `Could not approve — calculation failed. ${recalc.message}`,
    };
  }

  // A leaver's final pay needs its own approval, on these figures.
  const hold = await finalPayHold(payRun.id);
  if (hold) {
    return { status: "error", message: hold };
  }

  const approvedAt = new Date();

  try {
    await prisma.$transaction(async (transaction) => {
      await lockAdvisoryXact(transaction, "pay-run", payRun.id);
      const claimed = await transaction.payRun.updateMany({
        where: { id: payRun.id, status: "DRAFT" },
        data: {
          status: "APPROVED",
          approvedAt,
          approvedById: actor.actor.userId,
          approvalNote,
        },
      });
      assertClaimed(
        claimed,
        `Pay run ${payRun.runNumber} was already approved or changed by someone else. Refresh to see its current status.`,
      );

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "PayRun",
          entityId: payRun.id,
          description: `Approved paysheet for pay run ${payRun.runNumber} after calculating ${recalc.employeeCount} included employees.`,
          oldValues: {
            status: payRun.status,
            approvedAt: payRun.approvedAt?.toISOString() ?? null,
            approvedById: payRun.approvedById,
          },
          newValues: {
            status: "APPROVED",
            approvedAt: approvedAt.toISOString(),
            approvedById: actor.actor.userId,
            approvalNote,
            employeeCount: recalc.employeeCount,
            totalNet: recalc.totalNet,
            figuresChangedOnApprove: recalc.figuresChanged,
            // Audit M12: the Approval policy can switch the two-person
            // rule off, so each approval records whether it was in force
            // and whether the creator approved their own run.
            makerCheckerEnforced: approver.twoPerson,
            approvedByCreator:
              Boolean(payRun.createdById) &&
              payRun.createdById === actor.actor.userId,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    console.error("approveDraftPayRun failed:", error);
    return {
      status: "error",
      message: concurrencyAwareErrorMessage(
        error,
        "Could not approve the pay run.",
      ),
    };
  }

  revalidatePayRunPaths(payRun.id);

  await notifyPayRunApproved({
    organizationId: organization.id,
    payRunId: payRun.id,
    runNumber: payRun.runNumber,
    createdById: payRun.createdById,
    actorUserId: actor.actor.userId,
  });

  return {
    status: "success",
    message: `Paysheet calculated for ${recalc.employeeCount} employee${
      recalc.employeeCount === 1 ? "" : "s"
    } and locked for posting.${
      recalc.figuresChanged
        ? " Totals were refreshed during approval — review before posting."
        : ""
    }`,
  };
}

export async function postPayRun(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");

  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  // Pay engine step 2: hold while a background job is changing the figures.
  const busy = await payRunBusyReason({ organizationId: organization.id, payRunId });
  if (busy) {
    return { status: "error", message: busy };
  }

  const payRunForRecalc = await prisma.payRun.findUnique({
    where: { id: payRunId, organizationId: organization.id },
    include: {
      payrollPeriod: {
        select: {
          id: true,
          name: true,
          periodKey: true,
          periodStart: true,
          periodEnd: true,
        },
      },
      payslips: {
        select: {
          id: true,
          employeeId: true,
          employeeNumber: true,
          employeeName: true,
          status: true,
          grossPay: true,
          totalDeductions: true,
          netPay: true,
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
      },
    },
  });

  if (!payRunForRecalc) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  if (!canPostPayRun(payRunForRecalc.status)) {
    return {
      status: "error",
      message:
        "Only an approved paysheet can be posted. Calculate all employees, then approve, then post.",
    };
  }

  const includedPayslips = filterIncludedPayRunRows(payRunForRecalc.payslips);

  if (includedPayslips.length === 0) {
    return {
      status: "error",
      message:
        "This pay run has no included employees to post. Re-include someone first.",
    };
  }

  // Readiness gate at post time — refuse if any included employee is no longer ready.
  const readiness = await getPayrollReadiness({ taxYearAsOf: false });
  const readyById = new Map(
    readiness.rows.map((row) => [
      row.employeeId,
      {
        isReady: row.isReady,
        blockingIssues: row.blockingIssues,
      },
    ]),
  );
  const blocked = findEmployeesBlockedFromPayRun(
    includedPayslips.map((slip) => ({
      employeeId: slip.employeeId,
      employeeNumber: slip.employeeNumber,
      employeeName: slip.employeeName,
    })),
    readyById,
  );

  if (blocked.length > 0) {
    return {
      status: "error",
      message: formatBlockedEmployees(
        blocked,
        "Cannot post — some included employees are no longer payroll-ready:",
      ),
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  // Wave A: always refresh figures immediately before freeze.
  const recalc = await recalculateDraftPayRunCore({
    payRun: payRunForRecalc,
    actorUserId: actor.actor.userId,
    metadata,
    reason: "pre_post",
    clearApproval: false,
  });

  if (!recalc.ok) {
    return { status: "error", message: recalc.message };
  }

  if (recalc.figuresChanged) {
    return {
      status: "error",
      message:
        "Figures changed on the forced pre-post recalculation. Review the updated amounts, obtain approval again, then post.",
    };
  }

  const payRun = await prisma.payRun.findUnique({
    where: { id: payRunId, organizationId: organization.id },
    include: {
      payrollPeriod: {
        select: {
          id: true,
          name: true,
          periodKey: true,
          periodStart: true,
          periodEnd: true,
        },
      },
      payslips: {
        select: {
          id: true,
          employeeId: true,
          employeeNumber: true,
          employeeName: true,
          status: true,
          grossPay: true,
          totalDeductions: true,
          netPay: true,
        },
      },
    },
  });

  if (!payRun || !canPostPayRun(payRun.status)) {
    return {
      status: "error",
      message: "This pay run can't be posted right now. It may have been changed or posted already — refresh the page to see where it is now.",
    };
  }

  if (await payrollTwoPersonRule(organization.id)) {
    if (!payRun.approvedAt || !payRun.approvedById) {
      return {
        status: "error",
        message:
          "This pay run must be approved by another payroll officer before posting. Recalculation clears approval — approve again after reviewing figures.",
      };
    }

    if (payRun.approvedById === actor.actor.userId) {
      return {
        status: "error",
        message: APPROVED_IT_REASON,
      };
    }
  }

  const hold = await finalPayHold(payRun.id);
  if (hold) {
    return { status: "error", message: hold };
  }

  const postedAt = new Date();

  try {
    await prisma.$transaction(async (transaction) => {
      await postPayRunInTransaction(transaction, {
        payRun,
        actorUserId: actor.actor.userId,
        postedAt,
        metadata,
        expectedApprovedById: payRun.approvedById,
      });
    });
  } catch (error) {
    console.error("postPayRun failed:", error);
    return {
      status: "error",
      message:
        expectedErrorMessage(error) ??
        "The pay run wasn't posted, and nobody's pay was changed. Try again in a minute. If it keeps happening, tell your administrator.",
    };
  }

  for (const employeeId of await finishFinalPaysForPayRun(payRun.id, actor.actor.userId)) {
    revalidatePath(`/people/employees/${employeeId}/lifecycle`);
  }
  await finishPaidGratuitiesForPayRun(payRun.id, actor.actor.userId);

  revalidatePayRunPaths(payRun.id);

  // Pay engine step 2: the posted notices go out from a background job,
  // retried if they fail, so a mail hiccup never hangs or loses the post.
  await enqueuePayEngineJob({
    organizationId: organization.id,
    kind: "POST_FOLLOW_UPS",
    createdById: actor.actor.userId,
    payRunIds: [payRun.id],
    payload: {
      payRunId: payRun.id,
      runNumber: payRun.runNumber,
      periodName: payRun.payrollPeriod.name,
      actorUserId: actor.actor.userId,
      createdById: payRun.createdById,
      approvedById: payRun.approvedById,
    },
  });

  redirect(`/payroll/runs/${payRun.id}`);
}

/** POSTED → RECONCILED once payments are matched / returns resolved. */
export async function reconcilePayRun(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");

  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const payRun = await prisma.payRun.findUnique({
    where: { id: payRunId, organizationId: organization.id },
    select: { id: true, runNumber: true, status: true },
  });

  if (!payRun) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  if (!canReconcilePayRun(payRun.status)) {
    return {
      status: "error",
      message: "Post this pay run first, then mark it reconciled.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (transaction) => {
      const claimed = await transaction.payRun.updateMany({
        where: { id: payRun.id, status: "POSTED" },
        data: { status: "RECONCILED" },
      });
      assertClaimed(
        claimed,
        `Pay run ${payRun.runNumber} was already reconciled or changed by someone else. Refresh to see its current status.`,
      );

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "PayRun",
          entityId: payRun.id,
          description: `Marked pay run ${payRun.runNumber} reconciled — payments matched.`,
          oldValues: { status: payRun.status },
          newValues: { status: "RECONCILED" },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    console.error("reconcilePayRun failed:", error);
    return {
      status: "error",
      message: concurrencyAwareErrorMessage(
        error,
        "Could not reconcile the pay run.",
      ),
    };
  }

  revalidatePayRunPaths(payRun.id);
  return { status: "success", message: "Pay run marked reconciled." };
}

/** POSTED or RECONCILED → CLOSED (terminal — no further payment or reopen). */
export async function closePayRun(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  const closeWaiveReason = nullableText(formData, "closeWaiveReason");

  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  const payRun = await prisma.payRun.findUnique({
    where: { id: payRunId, organizationId: organization.id },
    select: {
      id: true,
      runNumber: true,
      status: true,
      payrollPayments: { select: { id: true }, take: 1 },
      achPaymentBatches: { select: { status: true } },
      payslips: {
        select: {
          status: true,
          releasedAt: true,
          emailDeliveryStatus: true,
        },
      },
    },
  });

  if (!payRun) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  if (!canClosePayRun(payRun.status)) {
    return {
      status: "error",
      message: "Post this pay run first, then close it.",
    };
  }

  const releaseSummary = summarizePayslipDelivery(payRun.payslips, await isEmailSetUp(organization.id));
  const disburseSentOrReconciled = payRun.achPaymentBatches.some((batch) =>
    batchStatusCountsAsDisburseSent(batch.status),
  );
  const closeDecision = decidePayRunClose(
    {
      status: payRun.status,
      paymentPrepared: payRun.payrollPayments.length > 0,
      disburseSentOrReconciled,
      postedPayslipCount: releaseSummary.postedCount,
      unreleasedCount: releaseSummary.unreleasedCount,
      releasePendingCount: releaseSummary.pendingCount,
    },
    closeWaiveReason,
  );

  if (!closeDecision.ok) {
    return {
      status: "error",
      message: closeDecision.message,
      fieldErrors: closeDecision.fieldErrors,
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const waivedGates = closeDecision.waived
    ? closeDecision.gates.filter((gate) => !gate.satisfied).map((gate) => gate.id)
    : [];

  try {
    await prisma.$transaction(async (transaction) => {
      const claimed = await transaction.payRun.updateMany({
        where: { id: payRun.id, status: { in: ["POSTED", "RECONCILED"] } },
        data: { status: "CLOSED" },
      });
      assertClaimed(
        claimed,
        `Pay run ${payRun.runNumber} was already closed or changed by someone else. Refresh to see its current status.`,
      );

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "PayRun",
          entityId: payRun.id,
          description: closeDecision.waived
            ? `Closed pay run ${payRun.runNumber} with waive (${waivedGates.join(", ")}): ${closeWaiveReason}`
            : `Closed pay run ${payRun.runNumber}. Close gates satisfied. No further payment or reopen without a new run.`,
          oldValues: { status: payRun.status },
          newValues: {
            status: "CLOSED",
            closeWaived: closeDecision.waived,
            closeWaiveReason: closeDecision.waived ? closeWaiveReason : null,
            waivedGates: closeDecision.waived ? waivedGates : [],
            closeGates: closeDecision.gates.map((gate) => ({
              id: gate.id,
              satisfied: gate.satisfied,
            })),
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
    });
  } catch (error) {
    console.error("closePayRun failed:", error);
    return {
      status: "error",
      message: concurrencyAwareErrorMessage(error, "Could not close the pay run."),
    };
  }

  revalidatePayRunPaths(payRun.id);
  return {
    status: "success",
    message: closeDecision.waived
      ? "Pay run closed with audited waive."
      : "Pay run closed.",
  };
}

export async function releasePayRunPayslips(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");

  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const result = await releasePayRunPayslipsCore({
      payRunId,
      actorUserId: actor.actor.userId,
      metadata,
    });

    if (result.released === 0) {
      return {
        status: "error",
        message:
          result.alreadyReleased > 0
            ? "All posted payslips on this run are already released."
            : "No posted payslips available to release.",
      };
    }

    revalidatePayRunPaths(payRunId);
    revalidatePath("/me/payslips");
    revalidatePath("/me/payslip");

    return {
      status: "success",
      message: !(await isEmailSetUp())
        ? `Released ${result.released} payslip${result.released === 1 ? "" : "s"}. Each person can now open theirs in the app.`
        : `Released ${result.released} payslip${result.released === 1 ? "" : "s"}; queued ${result.queued} email${result.queued === 1 ? "" : "s"}${
        result.skipped > 0
          ? `; skipped ${result.skipped} without email.`
          : "."
      }`,
    };
  } catch (error) {
    console.error("releasePayRunPayslips failed:", error);
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not release payslips.",
    };
  }
}

/** @deprecated Prefer releasePayRunPayslips — kept as alias for older callers. */
export async function emailPostedPayslips(
  previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  return releasePayRunPayslips(previousState, formData);
}

/**
 * Re-queue failed / skipped payslip emails through the SMTP queue.
 * Does not mark slips as sent — only the queue processor can.
 */
export async function retryPayRunPayslipEmailDelivery(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  const payslipId = nullableText(formData, "payslipId");

  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  if (!(await isEmailSetUp())) {
    return { status: "error", message: "Email isn't set up, so there is nothing to send. Released payslips can already be opened in the app." };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const result = await retryPayRunPayslipEmailDeliveryCore({
      payRunId,
      actorUserId: actor.actor.userId,
      metadata,
      payslipId,
      processQueue: true,
    });

    if (result.retried === 0 && result.queuedNew === 0) {
      return {
        status: "error",
        message: payslipId
          ? "Nothing to retry for this payslip (needs failed or skipped email delivery, and an address when skipped)."
          : "No failed or skippable payslip emails to retry on this run.",
      };
    }

    revalidatePayRunPaths(payRunId);
    revalidatePath("/reports/payroll/payslip-delivery");
    revalidatePath("/administration/notifications/email");

    const queued = result.retried + result.queuedNew;
    const sentNote =
      result.queue.sent > 0
        ? ` ${result.queue.sent} sent via SMTP.`
        : result.queue.failed > 0
          ? ` Queue still reporting ${result.queue.failed} failure${result.queue.failed === 1 ? "" : "s"} — check SMTP.`
          : " Queued for SMTP; status stays pending until delivery succeeds.";

    return {
      status: "success",
      message: `Re-queued ${queued} payslip email${queued === 1 ? "" : "s"}.${sentNote}`,
    };
  } catch (error) {
    console.error("retryPayRunPayslipEmailDelivery failed:", error);
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not retry payslip email delivery.",
    };
  }
}

export async function deleteDraftPayRun(
  _previousState: PayRunFormState,
  formData: FormData,
): Promise<PayRunFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");

  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });

  // Pay engine step 2: hold while a background job is changing the figures.
  const busy = await payRunBusyReason({ organizationId: organization.id, payRunId });
  if (busy) {
    return { status: "error", message: busy };
  }

  const payRun = await prisma.payRun.findFirst({
    where: { id: payRunId, organizationId: organization.id },
    include: {
      payrollPeriod: {
        select: {
          id: true,
          name: true,
          periodKey: true,
          periodEnd: true,
          status: true,
        },
      },
      _count: {
        select: { payslips: true },
      },
    },
  });

  if (!payRun) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  const recordDeletionAllowed = await isRecordDeletionAllowed(organization.id);

  if (isPayRunPosted(payRun.status) && recordDeletionAllowed) {
    const { years } = await getPayrollRetention(organization.id);
    const until = retentionBlocksDelete(payRun.payrollPeriod.periodEnd.toISOString(), years, new Date().toISOString());
    if (years != null && until) {
      return { status: "error", message: retentionBlockedMessage(years, until) };
    }
  }

  if (!canDeletePayRun(payRun.status, recordDeletionAllowed)) {
    return {
      status: "error",
      message: isPayRunPosted(payRun.status)
        ? POSTED_PAY_RUN_DELETE_OFF_MESSAGE
        : "This pay run cannot be deleted.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const runNumber = payRun.runNumber;
  if (isPayRunPosted(payRun.status) && textValue(formData, "confirmRunNumber") !== runNumber) {
    return { status: "error", message: `Type ${runNumber} to confirm.` };
  }
  const periodName = payRun.payrollPeriod.name;
  const periodKey = payRun.payrollPeriod.periodKey;
  const payslipCount = payRun._count.payslips;
  const statusLabel = payRunStatusLabel(payRun.status);

  try {
    await prisma.$transaction(async (transaction) => {
      await lockAdvisoryXact(transaction, "pay-run", payRun.id);
      const stillExists = await transaction.payRun.findUnique({
        where: { id: payRun.id },
        select: { status: true },
      });
      if (!stillExists) {
        throw new ConcurrentChangeError(
          `Pay run ${runNumber} was already deleted by someone else.`,
        );
      }
      // Posted a moment ago, say: what is put back and whether its number may
      // be used again both depend on it.
      if (stillExists.status !== payRun.status) {
        throw new ConcurrentChangeError(
          `Pay run ${runNumber} was just changed by someone else. Refresh to see its latest status.`,
        );
      }

      // Loan balances, leave, claims and gratuity go back to how they were.
      const putBack = await undoPayRunEffects(transaction, {
        id: payRun.id,
        runNumber,
        runKind: payRun.runKind,
        posted: isPayRunPosted(payRun.status),
        payrollPeriodId: payRun.payrollPeriodId,
      });

      const remainingPayRunCount = await transaction.payRun.count({
        where: {
          payrollPeriodId: payRun.payrollPeriodId,
          id: { not: payRun.id },
        },
      });
      const remainingPostedCount = await transaction.payRun.count({
        where: {
          payrollPeriodId: payRun.payrollPeriodId,
          id: { not: payRun.id },
          status: { in: ["POSTED", "RECONCILED", "CLOSED"] },
        },
      });

      const periodPlan = planPeriodAfterPayRunDelete({
        periodId: payRun.payrollPeriodId,
        periodStatus: payRun.payrollPeriod.status,
        remainingPayRunCount,
        remainingPostedCount,
      });

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "payroll",
          action: "DELETE",
          entityType: "PayRun",
          entityId: payRun.id,
          description: `Deleted ${statusLabel.toLowerCase()} pay run ${runNumber} for ${periodName} (${payslipCount} payslip${
            payslipCount === 1 ? "" : "s"
          }).`,
          oldValues: {
            runNumber,
            status: payRun.status,
            periodKey,
            periodName,
            periodStatus: payRun.payrollPeriod.status,
            payslipCount,
            periodPlan: periodPlan.action,
          },
          newValues: { putBack },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      const notificationRefs = await collectPayRunNotificationRefs(
        transaction,
        payRun.id,
      );
      await purgeNotificationsForRelatedEntities(transaction, notificationRefs);

      await deletePayRunDependents(transaction, { id: payRun.id });
      await transaction.payRun.delete({
        where: { id: payRun.id },
      });
      await handBackCancelledPayRunNumbers(transaction, organization.id);

      if (periodPlan.action === "delete_period") {
        await deletePayrollPeriodDependents(transaction, {
          id: periodPlan.periodId,
        });
        await transaction.payrollPeriod.delete({
          where: { id: periodPlan.periodId },
        });
      } else if (periodPlan.action === "reopen_period") {
        await transaction.payrollPeriod.update({
          where: { id: periodPlan.periodId },
          data: { status: "OPEN" },
        });
      }
    });
  } catch (error) {
    console.error("deleteDraftPayRun failed:", error);
    return {
      status: "error",
      message: concurrencyAwareErrorMessage(
        error,
        "Could not delete the pay run.",
      ),
    };
  }

  revalidatePath("/payroll");
  revalidatePath("/payroll/runs");
  revalidatePath(`/payroll/runs/${payRunId}`);
  revalidatePath(`/payroll/runs/${payRunId}/print`);
  revalidatePath("/notifications");
  revalidatePath("/me");
  redirect(
    `/payroll/runs?deleted=${encodeURIComponent(runNumber)}`,
  );
}
