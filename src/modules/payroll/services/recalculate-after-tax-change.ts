/**
 * Cascade after tax inputs change: refresh projection versions and
 * recalculate mutable (draft/approved) pay runs so open payroll picks up
 * the new math. Posted payslips are never rewritten.
 */

import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getEmployeeTaxYearPage } from "@/src/modules/payroll/data/get-employee-tax-year-page";
import { projectionToPersistedFields } from "@/src/modules/payroll/data/get-employee-month-payroll-history";
import { taxYearFromAsOfKey, toStatutoryAsOfKey } from "@/src/modules/payroll/lib/statutory-as-of";
import { recalculateDraftPayRunCore } from "@/src/modules/payroll/services/recalculate-draft-pay-run";
import { notifyPayRunReadyForReview } from "@/src/modules/payroll/services/notify-payroll-events";
import { enqueuePayEngineJob } from "@/src/modules/payroll/jobs/pay-engine-jobs";
import {
  OPEN_PAY_RUN_STATUSES,
  rateChangeReachesPayRun,
} from "@/src/modules/payroll/lib/rate-change-impact";

const emptyAudit: AuditRequestMetadata = {
  ipAddress: null,
  userAgent: null,
  clientHostName: null,
};

function dec(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value.toFixed(2));
}

export const payRunInclude = {
  payrollPeriod: {
    select: {
      id: true,
      name: true,
      periodStart: true,
      periodEnd: true,
      year: true,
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
} as const;

export type RecalculateAfterTaxChangeInput = {
  organizationId: string;
  taxYear: number;
  actorUserId: string;
  reason: string;
  /** Employee-scoped cascade. Omit for org-wide. */
  employeeId?: string;
  /**
   * Org-wide: only draft/approved runs whose period end is on/after this date.
   * Defaults to start of taxYear when omitted.
   */
  effectiveFrom?: Date;
  /**
   * When true, skip superseding APPROVED / REVIEW_REQUIRED projection versions
   * (e.g. right after projection approve auto-applies overrides).
   */
  skipProjectionRefresh?: boolean;
  metadata?: AuditRequestMetadata;
};

export type RecalculateAfterTaxChangeResult = {
  draftRunsRecalculated: number;
  draftRunsFailed: number;
  /** Recalculated runs that had been approved: their approval was cleared. */
  approvalsCleared: number;
  projectionsRefreshed: number;
  payRunIds: string[];
  /** Pay runs that could not be recalculated. */
  failedPayRunIds: string[];
  /**
   * Pay engine step 2: organisation-wide changes are recalculated in the
   * background. How many open pay runs were handed to that job (the counts
   * above are then 0; each run's page shows its progress).
   */
  queuedPayRuns: number;
};

function revalidateEmployeePaths(employeeId: string, taxYear: number) {
  try {
    revalidatePath(`/payroll/employees/${employeeId}`);
    revalidatePath(`/payroll/employees/${employeeId}/tax-year`);
    revalidatePath(`/payroll/employees/${employeeId}/payroll/${taxYear}`);
    revalidatePath(`/payroll/employees/${employeeId}/payslip`);
  } catch (error) {
    // Scripts / non-request contexts cannot revalidate; calc must still proceed.
    console.warn("[recalculateAfterTaxChange] revalidatePath skipped:", error);
  }
}

async function refreshProjectionVersion(input: {
  employeeId: string;
  taxYear: number;
  organizationId: string;
  actorUserId: string;
  reason: string;
  metadata: AuditRequestMetadata;
}): Promise<boolean> {
  const latest = await prisma.employeeAnnualPayrollProjection.findFirst({
    where: { employeeId: input.employeeId, taxYear: input.taxYear },
    orderBy: { version: "desc" },
    select: { id: true, version: true, status: true },
  });

  if (
    !latest ||
    (latest.status !== "APPROVED" && latest.status !== "REVIEW_REQUIRED")
  ) {
    return false;
  }

  const page = await getEmployeeTaxYearPage(input.employeeId, input.taxYear);
  if (!page?.annualProjection) {
    return false;
  }

  const fields = projectionToPersistedFields(page.annualProjection);

  await prisma.$transaction(async (tx) => {
    await tx.employeeAnnualPayrollProjection.update({
      where: { id: latest.id },
      data: { status: "SUPERSEDED" },
    });

    await tx.employeeAnnualPayrollProjection.create({
      data: {
        organizationId: input.organizationId,
        employeeId: input.employeeId,
        taxYear: input.taxYear,
        calculationDate: new Date(),
        version: latest.version + 1,
        status: "CALCULATED",
        previousEmployerTaxableIncome: dec(fields.previousEmployerTaxableIncome),
        currentEmployerActualTaxableIncome: dec(
          fields.currentEmployerActualTaxableIncome,
        ),
        projectedRemainingTaxableIncome: dec(
          fields.projectedRemainingTaxableIncome,
        ),
        projectedAnnualTaxableIncome: dec(fields.projectedAnnualTaxableIncome),
        projectedEmployeeNis: dec(fields.projectedEmployeeNis),
        projectedQualifyingNis: dec(fields.projectedQualifyingNis),
        projectedPension: dec(fields.projectedPension),
        projectedOtherQualifyingContributions: dec(
          fields.projectedOtherQualifyingContributions,
        ),
        personalAllowance: dec(fields.personalAllowance),
        allowableQualifyingDeduction: dec(fields.allowableQualifyingDeduction),
        projectedChargeableIncome: dec(fields.projectedChargeableIncome),
        projectedAnnualTaxLiability: dec(fields.projectedAnnualTaxLiability),
        previousEmployerPaye: dec(fields.previousEmployerPaye),
        currentEmployerPaye: dec(fields.currentEmployerPaye),
        manualTaxAdjustment: dec(fields.manualTaxAdjustment),
        remainingTaxLiability: dec(fields.remainingTaxLiability),
        remainingPayrollPeriods: fields.remainingPayrollPeriods,
        recommendedPayePerPeriod:
          fields.recommendedPayePerPeriod != null
            ? dec(fields.recommendedPayePerPeriod)
            : null,
        payFrequency: fields.payFrequency,
        warnings: [
          ...fields.warnings,
          `Auto-refreshed after tax change: ${input.reason}.`,
        ],
        calculationSnapshot: fields.calculationSnapshot,
        generatedByUserId: input.actorUserId,
      },
    });
  });

  return true;
}

async function listMutablePayRuns(input: {
  organizationId: string;
  taxYear: number;
  employeeId?: string;
  effectiveFrom: Date;
}) {
  const runs = await prisma.payRun.findMany({
    where: {
      organizationId: input.organizationId,
      status: { in: [...OPEN_PAY_RUN_STATUSES] },
      ...(input.employeeId
        ? { payslips: { some: { employeeId: input.employeeId } } }
        : {}),
    },
    include: payRunInclude,
  });
  // Same rule the rate forms warn with (rate-change-impact).
  const scope = {
    taxYear: input.taxYear,
    effectiveFromKey: input.effectiveFrom.toISOString().slice(0, 10),
  };
  return runs.filter((run) =>
    rateChangeReachesPayRun(
      {
        periodYear: run.payrollPeriod.year,
        periodEndKey: run.payrollPeriod.periodEnd.toISOString().slice(0, 10),
      },
      scope,
    ),
  );
}

/**
 * After an approved tax edit or org rate publish: refresh open projection
 * versions and recalculate mutable pay runs.
 */
export async function recalculateAfterTaxChange(
  input: RecalculateAfterTaxChangeInput,
): Promise<RecalculateAfterTaxChangeResult> {
  if (input.employeeId) {
    // One person: quick, so it is done now and the result shown at once.
    return runRateChangeRecalc(input);
  }
  // The whole organisation: every projection and open pay run. Done in the
  // background (Pay engine step 2) so the save answers at once; the pay runs
  // show progress and hold approval until it finishes.
  const effectiveFrom = input.effectiveFrom ?? new Date(`${input.taxYear}-01-01T00:00:00.000Z`);
  const payRunIds = (
    await listMutablePayRuns({ organizationId: input.organizationId, taxYear: input.taxYear, effectiveFrom })
  ).map((run) => run.id);
  await enqueuePayEngineJob({
    organizationId: input.organizationId,
    kind: "RATE_CHANGE_RECALC",
    createdById: input.actorUserId,
    payRunIds,
    payload: {
      taxYear: input.taxYear,
      actorUserId: input.actorUserId,
      reason: input.reason,
      effectiveFrom: effectiveFrom.toISOString(),
      skipProjectionRefresh: Boolean(input.skipProjectionRefresh),
      metadata: input.metadata ?? emptyAudit,
    },
  });
  return {
    draftRunsRecalculated: 0,
    draftRunsFailed: 0,
    approvalsCleared: 0,
    projectionsRefreshed: 0,
    payRunIds: [],
    failedPayRunIds: [],
    queuedPayRuns: payRunIds.length,
  };
}

/**
 * The recalculation itself: run now for one person, or by the background
 * job for the whole organisation. `onProgress` reports each step.
 */
export async function runRateChangeRecalc(
  input: RecalculateAfterTaxChangeInput,
  onProgress?: (done: number, total: number, label: string) => Promise<void>,
  resume?: {
    /** Projections already refreshed by an earlier try of the same job. */
    refreshedEmployeeIds: ReadonlySet<string>;
    onRefreshed: (employeeId: string) => Promise<void>;
  },
): Promise<RecalculateAfterTaxChangeResult> {
  const metadata = input.metadata ?? emptyAudit;
  const effectiveFrom =
    input.effectiveFrom ??
    new Date(`${input.taxYear}-01-01T00:00:00.000Z`);

  const result: RecalculateAfterTaxChangeResult = {
    draftRunsRecalculated: 0,
    draftRunsFailed: 0,
    approvalsCleared: 0,
    projectionsRefreshed: 0,
    payRunIds: [],
    failedPayRunIds: [],
    queuedPayRuns: 0,
  };

  try {
    const employeeIds = new Set<string>();

    if (input.employeeId) {
      employeeIds.add(input.employeeId);
    } else {
      const projectionEmployees =
        await prisma.employeeAnnualPayrollProjection.findMany({
          where: {
            organizationId: input.organizationId,
            taxYear: input.taxYear,
            status: { in: ["APPROVED", "REVIEW_REQUIRED"] },
          },
          select: { employeeId: true },
          distinct: ["employeeId"],
        });
      for (const row of projectionEmployees) {
        employeeIds.add(row.employeeId);
      }
    }

    const payRuns = await listMutablePayRuns({
      organizationId: input.organizationId,
      taxYear: input.taxYear,
      employeeId: input.employeeId,
      effectiveFrom,
    });
    const steps = employeeIds.size + payRuns.length;
    let stepsDone = 0;

    for (const employeeId of employeeIds) {
      await onProgress?.(stepsDone, steps, "updating tax projections");
      stepsDone += 1;
      if (!input.skipProjectionRefresh && !resume?.refreshedEmployeeIds.has(employeeId)) {
        const refreshed = await refreshProjectionVersion({
          employeeId,
          taxYear: input.taxYear,
          organizationId: input.organizationId,
          actorUserId: input.actorUserId,
          reason: input.reason,
          metadata,
        });
        if (refreshed) {
          result.projectionsRefreshed += 1;
        }
        await resume?.onRefreshed(employeeId);
      }
      revalidateEmployeePaths(employeeId, input.taxYear);
    }

    for (const payRun of payRuns) {
      await onProgress?.(stepsDone, steps, `pay run ${payRun.runNumber}`);
      stepsDone += 1;
      const hadApproval = Boolean(payRun.approvedAt);
      const recalc = await recalculateDraftPayRunCore({
        payRun,
        actorUserId: input.actorUserId,
        metadata,
        reason: "manual",
      });

      if (!recalc.ok) {
        result.draftRunsFailed += 1;
        result.failedPayRunIds.push(payRun.id);
        console.error(
          `[recalculateAfterTaxChange] pay run ${payRun.id}: ${recalc.message}`,
        );
        continue;
      }

      result.draftRunsRecalculated += 1;
      result.payRunIds.push(payRun.id);
      try {
        revalidatePath(`/payroll/runs/${payRun.id}`);
      } catch (error) {
        console.warn(
          "[recalculateAfterTaxChange] revalidatePath skipped:",
          error,
        );
      }

      if (hadApproval) {
        result.approvalsCleared += 1;
        await notifyPayRunReadyForReview({
          organizationId: input.organizationId,
          payRunId: payRun.id,
          runNumber: payRun.runNumber,
          periodName: payRun.payrollPeriod.name,
          actorUserId: input.actorUserId,
          reason: "approval_cleared",
        });
      }
    }

    try {
      revalidatePath("/payroll/runs");
    } catch (error) {
      console.warn(
        "[recalculateAfterTaxChange] revalidatePath skipped:",
        error,
      );
    }
  } catch (error) {
    console.error("[recalculateAfterTaxChange] failed:", error);
    // In the background job a failure is retried; inline it is logged as before.
    if (onProgress) throw error;
  }

  return result;
}

/** Resolve tax year from an effective-from date for org rate publishes. */
export function taxYearForEffectiveFrom(effectiveFrom: Date): number {
  return taxYearFromAsOfKey(toStatutoryAsOfKey(effectiveFrom));
}
