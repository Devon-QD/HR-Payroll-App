import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { ConcurrentChangeError, lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { allocateSystemReference } from "@/src/modules/numbering/services/numbering-service";
import { getPayrollReadiness } from "@/src/modules/payroll/data/get-payroll-readiness";
import {
  aggregatePayRunTotals,
  buildEmployeePayRunSnapshot,
  toPayslipCreateData,
  type PayRunEmployeeSnapshot,
} from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import { isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { formatBlockedEmployees } from "@/src/modules/payroll/lib/pay-run-readiness-gate";
import { notifyPayRunReadyForReview } from "@/src/modules/payroll/services/notify-payroll-events";
import {
  loadPayrollOrganizationName,
  planCorrectionDeltaForEmployee,
} from "@/src/modules/payroll/services/sync-correction-delta-lines";

/**
 * A draft CORRECTION or OFF_CYCLE run on a posted period. The posted run is
 * never touched: the new one is reviewed, approved and posted like any other.
 */
export async function createSupplementalRun(input: {
  organization: { id: string; defaultCurrency: string };
  actorUserId: string;
  audit: AuditRequestMetadata;
  sourcePayRunId: string;
  runKind: "CORRECTION" | "OFF_CYCLE";
  employeeIds: string[];
  notes: string | null;
  /** Asked again once nobody else can add one for these people; a message refuses. */
  check?: (transaction: Prisma.TransactionClient) => Promise<string | null>;
}): Promise<{ ok: true; payRunId: string; runNumber: string } | { ok: false; message: string }> {
  const { organization, sourcePayRunId, runKind, employeeIds, notes } = input;

  const source = await prisma.payRun.findUnique({
    where: { id: sourcePayRunId, organizationId: organization.id },
    include: {
      payrollPeriod: {
        select: {
          id: true,
          name: true,
          periodKey: true,
          periodStart: true,
          periodEnd: true,
          status: true,
        },
      },
    },
  });

  if (!source) {
    return { ok: false, message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  if (!isPayRunPosted(source.status)) {
    return {
      ok: false,
      message:
        "Correction and off-cycle runs can only be created from a posted pay run.",
    };
  }

  const uniqueEmployeeIds = [...new Set(employeeIds)];
  const readiness = await getPayrollReadiness({ taxYearAsOf: false });
  const readyById = new Map(
    readiness.rows.map((row) => [row.employeeId, row]),
  );

  const snapshots: PayRunEmployeeSnapshot[] = [];
  const correctionPlans: Array<{
    employeeId: string;
    snapshot: PayRunEmployeeSnapshot;
    suggestedLines: Awaited<
      ReturnType<typeof planCorrectionDeltaForEmployee>
    >["suggestedLines"];
  }> = [];
  const blocked: string[] = [];

  const organizationName =
    runKind === "CORRECTION"
      ? await loadPayrollOrganizationName(organization.id)
      : "";

  const sourceSlipsByEmployee =
    runKind === "CORRECTION"
      ? new Map(
          (
            await prisma.payslip.findMany({
              where: {
                payRunId: source.id,
                employeeId: { in: uniqueEmployeeIds },
                status: "POSTED",
              },
              select: { employeeId: true, snapshot: true },
            })
          ).map((slip) => [slip.employeeId, slip.snapshot] as const),
        )
      : new Map<string, unknown>();

  for (const employeeId of uniqueEmployeeIds) {
    const ready = readyById.get(employeeId);

    if (!ready?.isReady) {
      blocked.push(
        ready
          ? `${ready.displayName} (${ready.employeeNumber}): ${
              ready.blockingIssues.join(" ") || "Not payroll-ready."
            }`
          : `Unknown employee (${employeeId}).`,
      );
      continue;
    }

    if (runKind === "CORRECTION") {
      const planned = await planCorrectionDeltaForEmployee({
        employeeId,
        periodStart: source.payrollPeriod.periodStart,
        periodEnd: source.payrollPeriod.periodEnd,
        organizationName,
        sourceSnapshotRaw: sourceSlipsByEmployee.get(employeeId) ?? null,
        manualLines: [],
      });

      if (!planned.snapshot) {
        blocked.push(
          `${ready.displayName} (${ready.employeeNumber}): ${
            planned.message || "Could not calculate correction delta."
          }`,
        );
        continue;
      }

      snapshots.push(planned.snapshot);
      correctionPlans.push({
        employeeId,
        snapshot: planned.snapshot,
        suggestedLines: planned.suggestedLines,
      });
      continue;
    }

    const snapshot = await buildEmployeePayRunSnapshot(
      employeeId,
      source.payrollPeriod.periodEnd,
      {
        periodStart: source.payrollPeriod.periodStart,
        periodEnd: source.payrollPeriod.periodEnd,
      },
    );

    if (!snapshot || !snapshot.isReady) {
      blocked.push(
        `${ready.displayName} (${ready.employeeNumber}): ${
          snapshot?.blockingIssues.join(" ") ||
          "Could not calculate payslip snapshot."
        }`,
      );
      continue;
    }

    snapshots.push(snapshot);
  }

  if (blocked.length > 0) {
    return {
      ok: false,
      message: formatBlockedEmployees(
        blocked,
        "Cannot include employees who are not payroll-ready:",
      ),
    };
  }

  if (snapshots.length === 0) {
    return {
      ok: false,
      message: "There is nobody to pay on this extra run. Choose at least one person who is ready for payroll.",
    };
  }

  const totals = aggregatePayRunTotals(snapshots);
  const kindLabel = runKind === "CORRECTION" ? "correction" : "off-cycle";

  let payRunId = "";

  try {
    payRunId = await prisma.$transaction(async (transaction) => {
      // One extra payment at a time for a person, in one order for everybody.
      for (const employeeId of [...uniqueEmployeeIds].sort()) {
        await lockAdvisoryXact(transaction, "supplemental-pay", employeeId);
      }
      const refusal = await input.check?.(transaction);
      if (refusal) {
        throw new ConcurrentChangeError(refusal);
      }
      const runNumber = await allocateSystemReference(transaction, {
        organizationId: organization.id,
        sequenceCode: "PAY_RUN",
        missingError: "Pay run numbers haven't been set up yet. Ask an administrator to set up the pay run numbering in Settings.",
      });

      const payRun = await transaction.payRun.create({
        data: {
          organizationId: organization.id,
          payrollPeriodId: source.payrollPeriodId,
          runNumber,
          status: "DRAFT",
          runKind,
          payeeGroup: source.payeeGroup,
          sourcePayRunId: source.id,
          currency: source.currency || organization.defaultCurrency || "TTD",
          employeeCount: totals.employeeCount,
          totalGross: new Prisma.Decimal(totals.totalGross),
          totalDeductions: new Prisma.Decimal(totals.totalDeductions),
          totalNet: new Prisma.Decimal(totals.totalNet),
          notes,
          createdById: input.actorUserId,
        },
      });

      await transaction.payslip.createMany({
        data: snapshots.map((row) =>
          toPayslipCreateData({
            organizationId: organization.id,
            payRunId: payRun.id,
            payrollPeriodId: source.payrollPeriodId,
            row,
            status: "DRAFT",
          }),
        ),
      });

      if (runKind === "CORRECTION" && correctionPlans.length > 0) {
        const createdSlips = await transaction.payslip.findMany({
          where: { payRunId: payRun.id },
          select: { id: true, employeeId: true },
        });
        const payslipIdByEmployee = new Map(
          createdSlips.map((slip) => [slip.employeeId, slip.id]),
        );

        const autoLineRows = correctionPlans.flatMap((plan) => {
          const payslipId = payslipIdByEmployee.get(plan.employeeId);
          if (!payslipId || plan.suggestedLines.length === 0) {
            return [];
          }
          return plan.suggestedLines.map((line) => ({
            organizationId: organization.id,
            payRunId: payRun.id,
            payslipId,
            employeeId: plan.employeeId,
            lineType: line.lineType,
            code: line.code,
            label: line.label,
            amount: new Prisma.Decimal(line.amount),
            isTaxable: line.isTaxable,
            notes: line.notes,
            createdById: input.actorUserId,
          }));
        });

        if (autoLineRows.length > 0) {
          await transaction.payrollLineItem.createMany({ data: autoLineRows });
        }
      }

      const autoLineCount = correctionPlans.reduce(
        (sum, plan) => sum + plan.suggestedLines.length,
        0,
      );

      await transaction.auditEvent.create({
        data: {
          userId: input.actorUserId,
          moduleKey: "payroll",
          action: "CREATE",
          entityType: "PayRun",
          entityId: payRun.id,
          description: `Created ${kindLabel} draft pay run ${runNumber} for ${source.payrollPeriod.name} (${totals.employeeCount} employees), sourced from ${source.runNumber}.${
            runKind === "CORRECTION"
              ? ` Auto-suggested ${autoLineCount} correction delta line${autoLineCount === 1 ? "" : "s"}.`
              : ""
          }`,
          newValues: {
            runNumber,
            runKind,
            payeeGroup: source.payeeGroup,
            sourcePayRunId: source.id,
            periodKey: source.payrollPeriod.periodKey,
            employeeCount: totals.employeeCount,
            totalNet: totals.totalNet,
            ...(runKind === "CORRECTION"
              ? { autoCorrectionLineCount: autoLineCount }
              : {}),
          },
          ...input.audit,
        },
      });

      return payRun.id;
    });
  } catch (error) {
    if (!(error instanceof ConcurrentChangeError)) console.error("createSupplementalRun failed:", error);
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : "Could not create the supplemental pay run.",
    };
  }

  const createdRun = await prisma.payRun.findUniqueOrThrow({
    where: { id: payRunId },
    select: { runNumber: true },
  });
  await notifyPayRunReadyForReview({
    organizationId: organization.id,
    payRunId,
    runNumber: createdRun.runNumber,
    periodName: source.payrollPeriod.name,
    actorUserId: input.actorUserId,
    reason: "created",
  });
  return { ok: true, payRunId, runNumber: createdRun.runNumber };
}
