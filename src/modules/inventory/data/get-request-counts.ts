import "server-only";

import { prisma } from "@/lib/prisma";
import { listGovernedTasks } from "@/src/modules/governance/data/my-tasks";
import { INVENTORY_REQUEST } from "@/src/modules/inventory/services/request-subject";

/**
 * Stock requests waiting on this person, for Home: their Workflow Studio
 * steps, and (inventory.issue) requests with no route to decide or approved
 * ones to give out. The person's own requests never count.
 */
export async function countStockRequestsWaiting(viewer: { userId: string; organizationId: string; permissions: readonly string[]; canIssue: boolean }): Promise<number> {
  const [tasks, direct] = await Promise.all([
    listGovernedTasks(viewer, "mine").then((all) => all.filter((t) => t.subjectType === INVENTORY_REQUEST).map((t) => t.subjectId)),
    viewer.canIssue
      ? prisma.inventoryRequest.findMany({
          where: {
            organizationId: viewer.organizationId,
            requestedByUserId: { not: viewer.userId },
            OR: [{ status: "PENDING", governed: false }, { status: "APPROVED" }],
          },
          select: { id: true },
          take: 500,
        })
      : Promise.resolve([]),
  ]);
  return new Set([...tasks, ...direct.map((r) => r.id)]).size;
}
