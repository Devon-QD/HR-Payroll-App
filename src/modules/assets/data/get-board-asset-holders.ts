import { prisma } from "@/lib/prisma";
import { assetWhereFor } from "@/src/modules/assets/authz/get-asset-access";
import {
  boardTermState,
  type BoardTermState,
} from "@/src/modules/assets/lib/asset-holder";
import { boardOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

/**
 * Board members hold company assets too (owner decision, 2 Dec 2026). Their
 * term (engagement) decides when held assets must come back.
 */

const CLOSED_ENGAGEMENT_STATUSES = ["EXPIRED", "TERMINATED"] as const;

const engagementSelect = {
  where: {
    OR: [
      { isCurrent: true, status: "ACTIVE" as const },
      { status: { in: [...CLOSED_ENGAGEMENT_STATUSES] } },
    ],
  },
  orderBy: [{ isCurrent: "desc" as const }, { startDate: "desc" as const }],
  take: 1,
  select: {
    isCurrent: true,
    status: true,
    endDate: true,
    terminationDate: true,
  },
};

type EngagementRow = {
  isCurrent: boolean;
  status: string;
  endDate: Date | null;
  terminationDate: Date | null;
};

function termInput(engagement: EngagementRow | undefined) {
  if (!engagement) return null;
  const live = engagement.isCurrent && engagement.status === "ACTIVE";
  return {
    live,
    endDate: live ? engagement.endDate : (engagement.terminationDate ?? engagement.endDate),
  };
}

/** Term state for each Board member among `employeeIds` (staff ids are ignored). */
export async function getBoardTermStates(
  organizationId: string,
  employeeIds: string[],
  today: Date = new Date(),
): Promise<Map<string, BoardTermState>> {
  const ids = [...new Set(employeeIds)];
  if (ids.length === 0) {
    return new Map();
  }
  // board-allowed: assets are tracked for Board members (owner decision 2 Dec 2026)
  const board = await prisma.employee.findMany({
    where: { organizationId, id: { in: ids }, ...boardOnlyEmployeeWhere() },
    select: {
      id: true,
      employmentStatus: true,
      terminationDate: true,
      contracts: engagementSelect,
    },
  });
  return new Map(
    board.map((employee) => [
      employee.id,
      boardTermState(
        {
          employmentStatus: employee.employmentStatus,
          terminationDate: employee.terminationDate,
          engagement: termInput(employee.contracts[0]),
        },
        today,
      ),
    ]),
  );
}

/** Open custody count for one person (Board record quick facts). */
export async function countAssetsHeld(
  organizationId: string,
  employeeId: string,
): Promise<number> {
  return prisma.asset.count({
    where: {
      AND: [await assetWhereFor("view")],
      organizationId,
      archivedAt: null,
      assignedEmployeeId: employeeId,
    },
  });
}
