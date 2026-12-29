import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { DisposalDetails } from "@/src/modules/assets/lib/asset-lifetime";
import type { AssetDisposalStatus } from "@/src/modules/assets/lib/asset-loan";

/**
 * Writes why each asset is no longer used. Call before its status and holder
 * change: the department is the holder's at that moment, else the one
 * responsible for it. Money received belongs to the asset itself, never to
 * the paired items that go with it.
 */
export async function recordDisposal(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; assetIds: readonly string[]; status: AssetDisposalStatus; on: Date; userId: string; details: Partial<DisposalDetails> },
): Promise<void> {
  await endDisposal(tx, input);
  const assets = await tx.asset.findMany({
    where: { id: { in: [...input.assetIds] }, organizationId: input.organizationId },
    select: { id: true, currencyCode: true, responsibleDepartmentId: true, assignedEmployee: { select: { departmentId: true } } },
  });
  const { reason = null, outcome = null, proceeds = null, note = null } = input.details;
  await tx.assetDisposal.createMany({
    data: assets.map((asset) => ({
      organizationId: input.organizationId,
      assetId: asset.id,
      status: input.status,
      disposedOn: input.on,
      reason,
      outcome,
      proceeds: asset.id === input.assetIds[0] ? proceeds : null,
      currencyCode: asset.id === input.assetIds[0] && proceeds ? asset.currencyCode : null,
      note,
      departmentId: asset.assignedEmployee?.departmentId ?? asset.responsibleDepartmentId,
      createdByUserId: input.userId,
    })),
  });
}

/** Back in use: the record stays, marked as ended. */
export async function endDisposal(tx: Prisma.TransactionClient, input: { organizationId: string; assetIds: readonly string[]; userId: string }): Promise<void> {
  await tx.assetDisposal.updateMany({
    where: { organizationId: input.organizationId, assetId: { in: [...input.assetIds] }, reversedAt: null },
    data: { reversedAt: new Date(), reversedByUserId: input.userId },
  });
}
