import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { aggregateIncludedPayRunTotals } from "@/src/modules/payroll/lib/pay-run-membership";
import {
  formatSuspensionRange,
  isSuspensionExclusionReason,
  suspensionAppliesToPeriod,
  suspensionExclusionReason,
  suspensionsByEmployeeForPeriod,
} from "@/src/modules/payroll/lib/payroll-suspension";

/** employeeId → reason, for suspensions in force during the pay period. */
export async function loadSuspendedEmployeesForPeriod(input: {
  organizationId: string;
  periodStart: Date;
  periodEnd: Date;
}): Promise<Map<string, string>> {
  const rows = await prisma.payrollSuspension.findMany({
    where: { organizationId: input.organizationId, endedAt: null },
    select: {
      employeeId: true,
      startsOn: true,
      endsOn: true,
      endedAt: true,
      reason: true,
    },
  });
  const applicable = suspensionsByEmployeeForPeriod(rows, input);
  return new Map(
    [...applicable].map(([employeeId, row]) => [employeeId, row.reason]),
  );
}

function employeeLabel(employee: {
  firstName: string;
  lastName: string;
  preferredName: string | null;
}): string {
  return `${employee.preferredName?.trim() || employee.firstName} ${employee.lastName}`.trim();
}

function decimalNumber(value: { toString(): string }): number {
  return Number(value.toString());
}

/** Recompute stored run totals after membership changed (DRAFT runs only). */
export async function refreshRunTotals(
  tx: Prisma.TransactionClient,
  payRunId: string,
): Promise<void> {
  const slips = await tx.payslip.findMany({
    where: { payRunId },
    select: {
      status: true,
      grossPay: true,
      totalDeductions: true,
      netPay: true,
    },
  });
  const totals = aggregateIncludedPayRunTotals(
    slips.map((slip) => ({
      status: slip.status,
      grossPay: decimalNumber(slip.grossPay),
      totalDeductions: decimalNumber(slip.totalDeductions),
      netPay: decimalNumber(slip.netPay),
    })),
  );
  await tx.payRun.update({
    where: { id: payRunId },
    data: {
      employeeCount: totals.employeeCount,
      totalGross: new Prisma.Decimal(totals.totalGross),
      totalDeductions: new Prisma.Decimal(totals.totalDeductions),
      totalNet: new Prisma.Decimal(totals.totalNet),
    },
  });
}

/** Draft regular runs that hold a payslip for this employee. */
async function draftRunsForEmployee(organizationId: string, employeeId: string) {
  return prisma.payRun.findMany({
    where: {
      organizationId,
      status: "DRAFT",
      runKind: "REGULAR",
      payslips: { some: { employeeId } },
    },
    select: {
      id: true,
      runNumber: true,
      payrollPeriod: { select: { periodStart: true, periodEnd: true } },
      payslips: {
        where: { employeeId },
        select: { id: true, status: true, exclusionReason: true },
      },
    },
  });
}

export type SuspensionServiceResult =
  | { ok: true; message: string }
  | { ok: false; message: string };

export async function createPayrollSuspension(input: {
  organizationId: string;
  employeeId: string;
  startsOn: Date;
  endsOn: Date | null;
  reason: string;
  actorUserId: string;
  audit?: AuditRequestMetadata;
}): Promise<SuspensionServiceResult> {
  const employee = await prisma.employee.findFirst({
    where: { id: input.employeeId, organizationId: input.organizationId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      preferredName: true,
      employeeNumber: true,
    },
  });
  if (!employee) {
    return { ok: false, message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }

  const overlapping = await prisma.payrollSuspension.findMany({
    where: { employeeId: employee.id, endedAt: null },
    select: { startsOn: true, endsOn: true, endedAt: true },
  });
  const clash = overlapping.find((row) =>
    suspensionAppliesToPeriod(row, {
      periodStart: input.startsOn,
      periodEnd: input.endsOn ?? new Date(Date.UTC(9999, 0, 1)),
    }),
  );
  if (clash) {
    return {
      ok: false,
      message: `Payroll is already suspended for ${formatSuspensionRange(clash)}. End that suspension first, or pick other months.`,
    };
  }

  const draftRuns = await draftRunsForEmployee(
    input.organizationId,
    employee.id,
  );
  const range = formatSuspensionRange(input);
  const exclusionReason = suspensionExclusionReason(input.reason);
  const excludedOnRuns: string[] = [];

  await prisma.$transaction(async (tx) => {
    const suspension = await tx.payrollSuspension.create({
      data: {
        organizationId: input.organizationId,
        employeeId: employee.id,
        startsOn: input.startsOn,
        endsOn: input.endsOn,
        reason: input.reason,
        createdByUserId: input.actorUserId,
      },
      select: { id: true },
    });

    // Draft runs already created for a suspended month: exclude now so the
    // suspension takes effect without anyone revisiting the run.
    const now = new Date();
    for (const run of draftRuns) {
      if (
        !suspensionAppliesToPeriod(
          { startsOn: input.startsOn, endsOn: input.endsOn, endedAt: null },
          run.payrollPeriod,
        )
      ) {
        continue;
      }
      const drafts = run.payslips.filter((slip) => slip.status === "DRAFT");
      if (drafts.length === 0) {
        continue;
      }
      await lockAdvisoryXact(tx, "pay-run", run.id);
      const changed = await tx.payslip.updateMany({
        where: {
          id: { in: drafts.map((slip) => slip.id) },
          status: "DRAFT",
          payRun: { status: "DRAFT" },
        },
        data: {
          status: "EXCLUDED",
          excludedAt: now,
          excludedByUserId: input.actorUserId,
          exclusionReason,
        },
      });
      if (changed.count > 0) {
        await refreshRunTotals(tx, run.id);
        excludedOnRuns.push(run.runNumber);
      }
    }

    await recordAuditEvent(tx, {
      userId: input.actorUserId,
      organizationId: input.organizationId,
      moduleKey: "payroll",
      action: "CREATE",
      entityType: "PayrollSuspension",
      entityId: suspension.id,
      description: `Suspended payroll for ${employeeLabel(employee)} (${employee.employeeNumber}): ${range} — ${input.reason}${
        excludedOnRuns.length > 0
          ? `. Excluded from draft run${excludedOnRuns.length === 1 ? "" : "s"} ${excludedOnRuns.join(", ")}.`
          : ""
      }`,
      newValues: {
        employeeId: employee.id,
        startsOn: input.startsOn.toISOString().slice(0, 10),
        endsOn: input.endsOn?.toISOString().slice(0, 10) ?? null,
        reason: input.reason,
        excludedOnRuns,
      },
      ipAddress: input.audit?.ipAddress,
      userAgent: input.audit?.userAgent,
      clientHostName: input.audit?.clientHostName,
    });
  });

  return {
    ok: true,
    message:
      excludedOnRuns.length > 0
        ? `Payroll suspended for ${range}. Also excluded from draft run${excludedOnRuns.length === 1 ? "" : "s"} ${excludedOnRuns.join(", ")}.`
        : `Payroll suspended for ${range}.`,
  };
}

export async function endPayrollSuspension(input: {
  organizationId: string;
  suspensionId: string;
  actorUserId: string;
  audit?: AuditRequestMetadata;
}): Promise<SuspensionServiceResult> {
  const suspension = await prisma.payrollSuspension.findFirst({
    where: { id: input.suspensionId, organizationId: input.organizationId },
    include: {
      employee: {
        select: {
          firstName: true,
          lastName: true,
          preferredName: true,
          employeeNumber: true,
        },
      },
    },
  });
  if (!suspension) {
    return { ok: false, message: "We couldn't find this pay hold. It may have been deleted — refresh the page." };
  }
  if (suspension.endedAt) {
    return { ok: false, message: "This suspension has already ended." };
  }

  const [draftRuns, others] = await Promise.all([
    draftRunsForEmployee(input.organizationId, suspension.employeeId),
    prisma.payrollSuspension.findMany({
      where: {
        employeeId: suspension.employeeId,
        endedAt: null,
        id: { not: suspension.id },
      },
      select: { startsOn: true, endsOn: true, endedAt: true },
    }),
  ]);
  const range = formatSuspensionRange(suspension);
  const reincludedOnRuns: string[] = [];

  await prisma.$transaction(async (tx) => {
    const ended = await tx.payrollSuspension.updateMany({
      where: { id: suspension.id, endedAt: null },
      data: { endedAt: new Date(), endedByUserId: input.actorUserId },
    });
    if (ended.count === 0) {
      return;
    }

    // Undo only the exclusions this feature made, on runs still in draft,
    // and only where no other suspension still covers the month.
    for (const run of draftRuns) {
      if (
        !suspensionAppliesToPeriod(
          { ...suspension, endedAt: null },
          run.payrollPeriod,
        ) ||
        others.some((other) => suspensionAppliesToPeriod(other, run.payrollPeriod))
      ) {
        continue;
      }
      const excluded = run.payslips.filter(
        (slip) =>
          slip.status === "EXCLUDED" &&
          isSuspensionExclusionReason(slip.exclusionReason),
      );
      if (excluded.length === 0) {
        continue;
      }
      await lockAdvisoryXact(tx, "pay-run", run.id);
      const changed = await tx.payslip.updateMany({
        where: {
          id: { in: excluded.map((slip) => slip.id) },
          status: "EXCLUDED",
          payRun: { status: "DRAFT" },
        },
        data: {
          status: "DRAFT",
          excludedAt: null,
          excludedByUserId: null,
          exclusionReason: null,
        },
      });
      if (changed.count > 0) {
        await refreshRunTotals(tx, run.id);
        reincludedOnRuns.push(run.runNumber);
      }
    }

    await recordAuditEvent(tx, {
      userId: input.actorUserId,
      organizationId: input.organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "PayrollSuspension",
      entityId: suspension.id,
      description: `Ended payroll suspension for ${employeeLabel(suspension.employee)} (${suspension.employee.employeeNumber}): ${range}${
        reincludedOnRuns.length > 0
          ? `. Re-included on draft run${reincludedOnRuns.length === 1 ? "" : "s"} ${reincludedOnRuns.join(", ")} — recalculate before approving.`
          : ""
      }`,
      oldValues: { endedAt: null },
      newValues: { ended: true, reincludedOnRuns },
      ipAddress: input.audit?.ipAddress,
      userAgent: input.audit?.userAgent,
      clientHostName: input.audit?.clientHostName,
    });
  });

  return {
    ok: true,
    message:
      reincludedOnRuns.length > 0
        ? `Suspension ended. Re-included on draft run${reincludedOnRuns.length === 1 ? "" : "s"} ${reincludedOnRuns.join(", ")} — recalculate that run before approving.`
        : "Suspension ended — pay runs will include this employee again.",
  };
}
