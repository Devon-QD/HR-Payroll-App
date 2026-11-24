import type { Prisma } from "@/generated/prisma/client";

type ReleaseEmployeeAssetsClient = Pick<
  Prisma.TransactionClient,
  "asset" | "assetAssignment"
>;

/**
 * Prepare assets for hard-deleting employees (demo-data reset only).
 *
 * Asset assignments Restrict employee deletion, so this removes every
 * assignment row for the employees. Assets they currently hold are returned
 * the same way `returnAsset` does by default: AVAILABLE, no assignee, location
 * and condition unchanged. Assets in other statuses (repair, retired, lost)
 * keep their status and only lose the assignee link.
 */
export async function releaseEmployeeAssets(
  client: ReleaseEmployeeAssetsClient,
  employeeIds: readonly string[],
): Promise<{ assetsReturned: number; assignmentsDeleted: number }> {
  if (employeeIds.length === 0) {
    return { assetsReturned: 0, assignmentsDeleted: 0 };
  }

  const ids = [...employeeIds];

  const returned = await client.asset.updateMany({
    where: {
      status: "ASSIGNED",
      OR: [
        { assignedEmployeeId: { in: ids } },
        {
          assignments: {
            some: { employeeId: { in: ids }, returnedAt: null },
          },
        },
      ],
    },
    data: { status: "AVAILABLE", assignedEmployeeId: null },
  });

  await client.asset.updateMany({
    where: { assignedEmployeeId: { in: ids } },
    data: { assignedEmployeeId: null },
  });

  const deleted = await client.assetAssignment.deleteMany({
    where: { employeeId: { in: ids } },
  });

  return {
    assetsReturned: returned.count,
    assignmentsDeleted: deleted.count,
  };
}
