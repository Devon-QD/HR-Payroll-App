import "server-only";

import { prisma } from "@/lib/prisma";
import { listGovernedTasks } from "@/src/modules/governance/data/my-tasks";
import { itemsSummary, requestPersonName } from "@/src/modules/inventory/lib/requests";
import type { Within } from "@/src/modules/inventory/lib/stock-registers";
import { INVENTORY_REQUEST } from "@/src/modules/inventory/services/request-subject";

/** Listed one by one on Home; any more are counted together. */
const LISTED = 5;

export type StockRequestToDecide = {
  id: string;
  employeeId: string;
  forName: string;
  items: string;
  /** yyyy-mm-dd */
  neededBy: string | null;
  createdAt: string;
};

export type StockRequestsWaiting = {
  /** To decide and to give out, each once. */
  total: number;
  /** Approved, waiting to be given out. */
  toIssue: number;
  /** The oldest ones waiting for a decision. */
  toDecide: StockRequestToDecide[];
};

export const NO_STOCK_REQUESTS: StockRequestsWaiting = { total: 0, toIssue: 0, toDecide: [] };

/**
 * Stock requests waiting on this person, for Home: their Workflow Studio
 * steps, and (inventory.issue) requests with no route to decide or approved
 * ones to give out. The person's own requests never count.
 */
export async function getStockRequestsWaiting(viewer: { userId: string; organizationId: string; permissions: readonly string[]; canIssue: boolean; /** The kinds of stock that is for; null = all. */ within: Within }): Promise<StockRequestsWaiting> {
  const tasks = (await listGovernedTasks(viewer, "mine")).filter((t) => t.subjectType === INVENTORY_REQUEST).map((t) => t.subjectId);
  if (tasks.length === 0 && !viewer.canIssue) return NO_STOCK_REQUESTS;
  const rows = await prisma.inventoryRequest.findMany({
    where: {
      organizationId: viewer.organizationId,
      OR: [
        { id: { in: tasks } },
        ...(viewer.canIssue
          ? [{ requestedByUserId: { not: viewer.userId }, OR: [{ status: "PENDING", governed: false }, { status: "APPROVED" }], ...(viewer.within ? { lines: { some: {}, every: { item: { categoryId: { in: [...viewer.within] } } } } } : {}) }]
          : []),
      ],
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, status: true },
    take: 500,
  });
  const decideIds = rows.filter((r) => r.status === "PENDING").map((r) => r.id);
  const listed = decideIds.length === 0 ? [] : await prisma.inventoryRequest.findMany({
    where: { organizationId: viewer.organizationId, id: { in: decideIds.slice(0, LISTED) } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      employeeId: true,
      neededBy: true,
      createdAt: true,
      employee: { select: { firstName: true, lastName: true, preferredName: true } },
      lines: { orderBy: { lineNo: "asc" }, select: { quantity: true, item: { select: { name: true } } } },
    },
  });
  return {
    total: rows.length,
    toIssue: rows.filter((r) => r.status === "APPROVED").length,
    toDecide: listed.map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      forName: requestPersonName(r.employee),
      items: itemsSummary(r.lines),
      neededBy: r.neededBy?.toISOString().slice(0, 10) ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
