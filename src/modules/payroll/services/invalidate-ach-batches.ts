import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { sumMoney } from "@/src/modules/payroll/lib/money";
import { FCB_TT_LEGACY_NACHA_NO_HEADER_V1 } from "@/src/modules/payroll/lib/ach/fcb-legacy-format";

function money(value: { toString(): string }): number {
  return Number(value.toString());
}

/**
 * When the payroll payments a generated ACH file pays have changed, mark that
 * batch INVALIDATED so officers must regenerate.
 *
 * Compared line by line: each included detail against the allocation it pays.
 * A detail whose allocation was cancelled, or whose amount no longer matches,
 * makes the file stale. Allocations the file never carries (MANUAL settlement,
 * paid outside ACH) and details excluded from export are not compared, so a
 * run with a manual payee no longer invalidates every file it generates.
 */
export async function invalidateAchBatchesIfPayrollChanged(input: {
  payRunId: string;
  organizationId: string;
  actorUserId?: string | null;
  audit?: AuditRequestMetadata;
}): Promise<{ invalidatedBatchIds: string[] }> {
  const batches = await prisma.achPaymentBatch.findMany({
    where: {
      payRunId: input.payRunId,
      organizationId: input.organizationId,
      status: { in: ["GENERATED", "EXPORTED", "RELEASED"] },
      OR: [
        { exportFormat: FCB_TT_LEGACY_NACHA_NO_HEADER_V1 },
        { bankExportProfile: { adapterKind: "FIRST_CITIZENS_IMPORT" } },
      ],
    },
    select: {
      id: true,
      controlTotalAmount: true,
      batchNumber: true,
      details: {
        where: { excludedFromExport: false },
        select: {
          amount: true,
          payrollPaymentAllocation: { select: { amount: true, status: true } },
        },
      },
    },
  });

  if (batches.length === 0) {
    return { invalidatedBatchIds: [] };
  }

  const invalidatedBatchIds: string[] = [];

  for (const batch of batches) {
    const batchTotal = money(batch.controlTotalAmount);
    const changed = batch.details.some(
      (detail) =>
        detail.payrollPaymentAllocation.status === "CANCELLED" ||
        Math.abs(money(detail.amount) - money(detail.payrollPaymentAllocation.amount)) >= 0.005,
    );
    if (!changed) {
      continue;
    }
    const currentTotal = sumMoney(
      ...batch.details
        .filter((detail) => detail.payrollPaymentAllocation.status !== "CANCELLED")
        .map((detail) => money(detail.payrollPaymentAllocation.amount)),
    );

    await prisma.achPaymentBatch.update({
      where: { id: batch.id },
      data: {
        status: "INVALIDATED",
        notes: `Invalidated: the payments in this file changed (now ${currentTotal.toFixed(2)}, file ${batchTotal.toFixed(2)}). Regenerate required.`,
      },
    });
    invalidatedBatchIds.push(batch.id);

    if (input.actorUserId) {
      await recordAuditEvent(prisma, {
        userId: input.actorUserId,
        organizationId: input.organizationId,
        moduleKey: "payroll",
        action: "INVALIDATE_ACH_BATCH",
        entityType: "AchPaymentBatch",
        entityId: batch.id,
        description: `Invalidated ACH batch ${batch.batchNumber} after payroll amounts changed.`,
        newValues: {
          status: "INVALIDATED",
          previousControlTotal: batchTotal,
          currentPayrollTotal: currentTotal,
        },
        ...input.audit,
      });
    }
  }

  return { invalidatedBatchIds };
}

/**
 * Soft-exclude an allocation from the open ACH batch (preview + regenerate).
 */
export async function setAchDetailExclusion(input: {
  batchId: string;
  detailId: string;
  excluded: boolean;
  reason?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const detail = await prisma.achPaymentBatchDetail.findFirst({
    where: {
      id: input.detailId,
      achPaymentBatchId: input.batchId,
    },
    select: { id: true },
  });
  if (!detail) {
    return { ok: false, error: "We couldn't find this bank file line. It may have been deleted — refresh the page." };
  }

  await prisma.achPaymentBatchDetail.update({
    where: { id: detail.id },
    data: {
      excludedFromExport: input.excluded,
      exclusionReason: input.excluded
        ? input.reason?.trim() || "Excluded by payroll officer"
        : null,
    },
  });

  return { ok: true };
}

export async function refreshBatchControlTotal(
  batchId: string,
): Promise<void> {
  const details = await prisma.achPaymentBatchDetail.findMany({
    where: {
      achPaymentBatchId: batchId,
      excludedFromExport: false,
    },
    select: { amount: true },
  });
  const total = sumMoney(...details.map((row) => money(row.amount)));
  await prisma.achPaymentBatch.update({
    where: { id: batchId },
    data: {
      controlTotalAmount: new Prisma.Decimal(total.toFixed(2)),
      detailCount: details.length,
    },
  });
}
