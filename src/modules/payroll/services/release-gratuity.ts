import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { ConcurrentChangeError, assertClaimed, lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { payRunBusyReason } from "@/src/modules/payroll/jobs/pay-engine-jobs";
import { toPayslipRecalcUpdateData, type PayRunEmployeeSnapshot } from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import { payRunHoldsGratuity, statusBeforeApproval, undoApprovalBlocker } from "@/src/modules/payroll/lib/gratuity-undo";
import { refreshRunTotals } from "@/src/modules/payroll/services/payroll-suspensions";
import { buildDraftPayslipSnapshot } from "@/src/modules/payroll/services/recalculate-draft-pay-run";

const GRATUITY_CODES = ["GRATUITY", "GRATUITY_TAX"] as const;
const isGratuityLine = (line: { code: string }) => GRATUITY_CODES.some((code) => code === line.code);

const MOVED_ON = "Someone else changed this gratuity or its pay run at the same time. Refresh the page to see where it is now.";
const NOT_FOUND = "We couldn't find this settlement. It may have been deleted — refresh the page.";

export type ReleaseGratuityResult =
  | { ok: true; employeeId: string; contractId: string; payRun: { id: string; runNumber: string } | null; payslipRemoved: boolean }
  | { ok: false; message: string };

const WHAT = { void: "Voided gratuity settlement", undo: "Undid the approval of gratuity settlement", unschedule: "Took gratuity settlement" } as const;

const lineSelect = { id: true, lineType: true, code: true, label: true, amount: true, isTaxable: true, notes: true } as const;
const lineMark = (lines: readonly { id: string; amount: { toString(): string } }[]) =>
  lines.map((line) => `${line.id}:${line.amount.toString()}`).sort().join("|");

/**
 * Takes back an approved gratuity: "undo" returns it to where it was before
 * approval, "void" cancels it, "unschedule" only takes it off its pay run and
 * leaves it approved. If it is on a draft pay run it comes off that run in the
 * same transaction, so the run can never pay the old amount. An approved or
 * posted run holds it, and nothing changes.
 */
export async function releaseGratuity(input: {
  settlementId: string;
  organizationId: string;
  actorUserId: string;
  reason: string;
  to: "undo" | "void" | "unschedule";
  metadata: AuditRequestMetadata;
}): Promise<ReleaseGratuityResult> {
  const settlement = await prisma.employeeGratuitySettlement.findFirst({
    where: { id: input.settlementId, organizationId: input.organizationId },
    include: {
      payRun: { include: { payrollPeriod: { select: { periodStart: true, periodEnd: true } } } },
      payslip: { include: { lineItems: { select: lineSelect } } },
    },
  });
  if (!settlement) return { ok: false, message: NOT_FOUND };
  const { payRun, payslip } = settlement;

  if (input.to === "undo") {
    const blocker = undoApprovalBlocker({ status: settlement.status, taxRemittanceStatus: settlement.taxRemittanceStatus, payRun });
    if (blocker) return { ok: false, message: blocker };
  } else if (input.to === "unschedule") {
    if (settlement.status !== "SCHEDULED" || !payRun) return { ok: false, message: MOVED_ON };
    const held = payRunHoldsGratuity(payRun);
    if (held) return { ok: false, message: held };
  } else {
    if (settlement.status === "PAID" || settlement.status === "VOID") {
      return { ok: false, message: `This gratuity is already ${settlement.status === "PAID" ? "paid" : "cancelled"}, so it can't be cancelled.` };
    }
    const held = payRunHoldsGratuity(payRun);
    if (held) return { ok: false, message: held };
  }

  // Approved as part of somebody's final pay: that is changed in one place.
  const finalPay = await prisma.finalPay.findFirst({
    where: { employeeId: settlement.employeeId, status: "APPROVED", approvedAt: settlement.approvedAt ?? undefined, approvedByUserId: settlement.approvedByUserId },
    select: { id: true },
  });
  if (finalPay && settlement.approvedAt) {
    return { ok: false, message: "This gratuity was approved as part of a final pay. Open that final pay and choose Take it back to change." };
  }

  // Taking it off the run would change a final pay that run carries.
  if (input.to === "unschedule" && (await prisma.finalPay.count({ where: { employeeId: settlement.employeeId, status: "APPROVED", payRunId: settlement.payRunId } })) > 0) {
    return { ok: false, message: "This gratuity is on the run as part of an approved final pay. Open that final pay and choose Take it back to change." };
  }

  if (payRun) {
    const busy = await payRunBusyReason({ organizationId: input.organizationId, payRunId: payRun.id });
    if (busy) return { ok: false, message: busy };
  }

  // The payslip without the gratuity is worked out first; a payslip that held
  // nothing else goes, or the run would pay that person a whole month instead.
  const kept = payslip?.lineItems.filter((line) => !isGratuityLine(line)) ?? [];
  const gratuityOnly = payslip != null && Number(payslip.baseSalary) <= 0 && kept.length === 0;
  let rebuilt: PayRunEmployeeSnapshot | null = null;
  if (payRun && payslip?.status === "DRAFT" && !gratuityOnly) {
    const result = await buildDraftPayslipSnapshot({ payRun, payslip: { ...payslip, lineItems: kept } });
    if (!result.ok) {
      return { ok: false, message: `The gratuity can't come off pay run ${payRun.runNumber} yet, because the payslip can't be worked out without it. ${result.message}` };
    }
    if (Number(payslip.baseSalary) <= 0 && result.snapshot.baseSalary > 0) {
      return { ok: false, message: `${payslip.employeeName}'s payslip on pay run ${payRun.runNumber} has other items on it, and taking the gratuity off would add a full month's salary. Remove those items from the pay run first, then try again.` };
    }
    rebuilt = result.snapshot;
  }

  const now = new Date();
  const status = input.to === "void" ? "VOID" : input.to === "unschedule" ? "APPROVED" : statusBeforeApproval({ snapshot: settlement.calculationSnapshot, calculatedAt: settlement.calculatedAt });

  await prisma.$transaction(async (tx) => {
    if (payRun) {
      // Same lock as approving, posting and deleting the run; the row is held
      // too, so it can't be approved until this is saved.
      await lockAdvisoryXact(tx, "pay-run", payRun.id);
      const [held] = await tx.$queryRaw<{ status: string }[]>(Prisma.sql`SELECT "status"::text AS "status" FROM "payroll"."pay_runs" WHERE "id" = ${payRun.id} FOR UPDATE`);
      if (held?.status !== "DRAFT") throw new ConcurrentChangeError(MOVED_ON);
    }
    // Only one person can move it on from what was read above.
    assertClaimed(
      await tx.employeeGratuitySettlement.updateMany({
        where: { id: settlement.id, status: settlement.status, updatedAt: settlement.updatedAt },
        data: {
          status,
          payRunId: null,
          payslipId: null,
          scheduledAt: null,
          ...(input.to === "void"
            ? { voidedAt: now, voidedByUserId: input.actorUserId, voidReason: input.reason }
            : input.to === "undo"
              ? { approvedAt: null, approvedByUserId: null }
              : {}),
        },
      }),
      MOVED_ON,
    );

    if (payRun && payslip) {
      const lines = await tx.payrollLineItem.findMany({ where: { payslipId: payslip.id }, select: { id: true, amount: true } });
      if (lineMark(lines) !== lineMark(payslip.lineItems)) throw new ConcurrentChangeError(MOVED_ON);
      if (gratuityOnly) {
        await tx.payslip.delete({ where: { id: payslip.id } });
      } else {
        await tx.payrollLineItem.deleteMany({ where: { payslipId: payslip.id, code: { in: [...GRATUITY_CODES] } } });
        if (rebuilt) await tx.payslip.update({ where: { id: payslip.id }, data: toPayslipRecalcUpdateData(rebuilt) });
      }
      await refreshRunTotals(tx, payRun.id);
    }

    await recordAuditEvent(tx, {
      userId: input.actorUserId,
      organizationId: input.organizationId,
      moduleKey: "payroll",
      action: "UPDATE",
      entityType: "EmployeeGratuitySettlement",
      entityId: settlement.id,
      description: `${WHAT[input.to]} ${settlement.id}${payRun ? `${input.to === "unschedule" ? "" : " and took it"} off draft pay run ${payRun.runNumber}` : ""}. Reason: ${input.reason}`,
      oldValues: {
        status: settlement.status,
        approvedAt: settlement.approvedAt?.toISOString() ?? null,
        approvedByUserId: settlement.approvedByUserId,
        grossAmount: settlement.grossAmount.toString(),
        taxAmount: settlement.taxAmount.toString(),
        netAmount: settlement.netAmount.toString(),
        payRunId: settlement.payRunId,
      },
      newValues: { status, reason: input.reason, ...(input.to === "undo" ? { approvalUndone: true } : {}) },
      ...input.metadata,
    });
  });

  return { ok: true, employeeId: settlement.employeeId, contractId: settlement.contractId, payRun: payRun ? { id: payRun.id, runNumber: payRun.runNumber } : null, payslipRemoved: gratuityOnly };
}
