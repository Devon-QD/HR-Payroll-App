import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { assetDisplayName } from "@/src/modules/assets/lib/employee-assigned-asset";

/** One custody movement for a person (open or returned), newest first. */
export type HolderAssignmentHistoryRow = {
  id: string;
  assetId: string;
  assetNumber: string;
  assetName: string;
  assignmentType: string;
  assignedAt: string;
  expectedReturnAt: string | null;
  returnedAt: string | null;
  conditionAtIssue: string | null;
  conditionAtReturn: string | null;
};

/**
 * Custody movements for one holder (staff or Board member), limited to the
 * assets inside `scope` (the viewer's asset access).
 */
export async function getHolderAssignmentHistory(
  organizationId: string,
  employeeId: string,
  scope: Prisma.AssetWhereInput,
  limit = 100,
): Promise<HolderAssignmentHistoryRow[]> {
  const rows = await prisma.assetAssignment.findMany({
    where: { organizationId, employeeId, asset: scope },
    orderBy: [{ assignedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: {
      id: true,
      assignmentType: true,
      assignedAt: true,
      expectedReturnAt: true,
      returnedAt: true,
      conditionAtIssue: true,
      conditionAtReturn: true,
      asset: {
        select: { id: true, assetNumber: true, manufacturer: true, modelName: true },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    assetId: row.asset.id,
    assetNumber: row.asset.assetNumber,
    assetName: assetDisplayName(row.asset),
    assignmentType: row.assignmentType,
    assignedAt: row.assignedAt.toISOString(),
    expectedReturnAt: row.expectedReturnAt?.toISOString() ?? null,
    returnedAt: row.returnedAt?.toISOString() ?? null,
    conditionAtIssue: row.conditionAtIssue,
    conditionAtReturn: row.conditionAtReturn,
  }));
}
