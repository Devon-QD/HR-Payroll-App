import type { Prisma } from "@/generated/prisma/client";

/**
 * End these grants and everything delegated from them, so no child outlives
 * its parent. Rows are kept. Returns every id ended.
 */
export async function revokeGrantTree(
  tx: Prisma.TransactionClient,
  grantIds: readonly string[],
  by: { at: Date; byUserId: string; reason: string },
): Promise<string[]> {
  const ids: string[] = [];
  let frontier = [...grantIds];
  while (frontier.length > 0) {
    ids.push(...frontier);
    const children = await tx.assetAccessGrant.findMany({
      where: { delegatedFromGrantId: { in: frontier }, revokedAt: null },
      select: { id: true },
    });
    frontier = children.map((child) => child.id).filter((id) => !ids.includes(id));
  }
  if (ids.length > 0) {
    await tx.assetAccessGrant.updateMany({
      where: { id: { in: ids }, revokedAt: null },
      data: { revokedAt: by.at, revokedByUserId: by.byUserId, revokeReason: by.reason },
    });
  }
  return ids;
}
