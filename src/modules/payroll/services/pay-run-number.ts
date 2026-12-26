import type { Prisma } from "@/generated/prisma/client";
import { formatSequenceReference } from "@/src/modules/admin/lib/numbering-sequence";
import { allocateSystemReference } from "@/src/modules/numbering/services/numbering-service";

const PAY_RUN_SEQUENCE = "PAY_RUN";

/**
 * Steps the pay run counter back over numbers whose run was cancelled, so the
 * next run takes them and the sequence stays close together.
 *
 * Only from the newest number down, and only while the number has no run and
 * the audit trail says it was deleted before it was ever posted. A number that
 * was posted once is on payslips and bank files, so it is never used again; a
 * gap somebody left on purpose in Settings has no deletion behind it and stays.
 */
export async function handBackCancelledPayRunNumbers(tx: Prisma.TransactionClient, organizationId: string): Promise<void> {
  // Held to the end, so nobody takes the next number while this one is checked.
  await tx.$queryRaw`select id from core.numbering_sequences where "organizationId" = ${organizationId} and "sequenceCode" = ${PAY_RUN_SEQUENCE} for update`;
  const sequence = await tx.numberingSequence.findFirst({
    where: { organizationId, sequenceCode: PAY_RUN_SEQUENCE, isActive: true },
  });
  if (!sequence) return;

  let current = sequence.currentNumber;
  while (current > BigInt(0)) {
    const runNumber = formatSequenceReference({ ...sequence, value: current });
    if (await tx.payRun.findFirst({ where: { organizationId, runNumber }, select: { id: true } })) break;
    const deletions = await tx.auditEvent.findMany({
      where: {
        moduleKey: "payroll",
        action: "DELETE",
        entityType: "PayRun",
        OR: [{ organizationId }, { organizationId: null }],
        oldValues: { path: ["runNumber"], equals: runNumber },
      },
      select: { oldValues: true },
    });
    const neverPosted = deletions.every(({ oldValues }) => {
      const status = (oldValues as { status?: unknown } | null)?.status;
      return status === "DRAFT" || status === "APPROVED";
    });
    if (deletions.length === 0 || !neverPosted) break;
    current -= BigInt(1);
  }
  if (current !== sequence.currentNumber) {
    await tx.numberingSequence.update({
      where: { id: sequence.id },
      data: { currentNumber: current, version: { increment: 1 } },
    });
  }
}

/** The number for a new pay run of any kind: a cancelled one first, else the next. */
export async function takePayRunNumber(tx: Prisma.TransactionClient, organizationId: string): Promise<string> {
  await handBackCancelledPayRunNumbers(tx, organizationId);
  return allocateSystemReference(tx, {
    organizationId,
    sequenceCode: PAY_RUN_SEQUENCE,
    missingError: "Pay run numbers haven't been set up yet. Ask an administrator to set up the pay run numbering in Settings.",
  });
}
