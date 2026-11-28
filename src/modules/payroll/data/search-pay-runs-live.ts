import { prisma } from "@/lib/prisma";
import {
  ENTITY_SEARCH_LIMIT,
  PAY_RUN_SEARCH_MIN_LENGTH,
} from "@/src/lib/command-palette-search";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";

export { PAY_RUN_SEARCH_MIN_LENGTH };

export type PayRunSearchHit = {
  id: string;
  runNumber: string;
  status: string;
  periodName: string;
  periodKey: string;
};

/**
 * Lightweight pay-run typeahead for Cmd+K — run number or period name/key.
 */
export async function searchPayRunsLive(
  query: string,
  options?: { actorUserId?: string | null },
): Promise<PayRunSearchHit[]> {
  const trimmed = query.trim();
  if (trimmed.length < PAY_RUN_SEARCH_MIN_LENGTH) {
    return [];
  }

  const organization = await resolvePayrollOrganization({
    actorUserId: options?.actorUserId,
  });

  const rows = await prisma.payRun.findMany({
    where: {
      organizationId: organization.id,
      OR: [
        { runNumber: { contains: trimmed, mode: "insensitive" } },
        {
          payrollPeriod: {
            OR: [
              { name: { contains: trimmed, mode: "insensitive" } },
              { periodKey: { contains: trimmed, mode: "insensitive" } },
            ],
          },
        },
      ],
    },
    orderBy: [{ createdAt: "desc" }],
    take: ENTITY_SEARCH_LIMIT,
    select: {
      id: true,
      runNumber: true,
      status: true,
      payrollPeriod: {
        select: { name: true, periodKey: true },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    runNumber: row.runNumber,
    status: row.status,
    periodName: row.payrollPeriod.name,
    periodKey: row.payrollPeriod.periodKey,
  }));
}
