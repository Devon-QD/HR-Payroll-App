import "server-only";

import { prisma } from "@/lib/prisma";
import { APP_TIME_ZONE } from "@/src/lib/today";

export type TodaysTicket = { id: string; at: string; what: string; who: string | null; undone: boolean };

/** What this person gave out at the counter today, newest first. */
export async function getTodaysTickets(organizationId: string, userId: string, today: string): Promise<TodaysTicket[]> {
  const rows = await prisma.assetHandout.findMany({
    where: { organizationId, createdByUserId: userId, createdAt: { gte: new Date(`${today}T00:00:00-04:00`) } },
    orderBy: { createdAt: "desc" },
    take: 8,
    select: {
      id: true,
      createdAt: true,
      undoneAt: true,
      assignments: { select: { asset: { select: { assetNumber: true, parentAssetId: true } }, employee: { select: { firstName: true, lastName: true, preferredName: true } } } },
      transactions: {
        select: {
          number: true,
          recipientEmployee: { select: { firstName: true, lastName: true, preferredName: true } },
          recipientAsset: { select: { assetNumber: true } },
          recipientDepartment: { select: { name: true } },
          lines: { select: { item: { select: { name: true } } } },
        },
      },
    },
  });
  const name = (e: { firstName: string; lastName: string; preferredName: string | null } | null | undefined) => (e ? `${e.preferredName?.trim() || e.firstName} ${e.lastName}` : null);
  return rows.map((row) => {
    const parts = [...row.assignments.filter((a) => !a.asset.parentAssetId).map((a) => a.asset.assetNumber), ...row.transactions.flatMap((t) => t.lines.map((l) => l.item.name))];
    const issue = row.transactions[0];
    return {
      id: row.id,
      at: new Intl.DateTimeFormat("en-TT", { timeZone: APP_TIME_ZONE, hour: "numeric", minute: "2-digit" }).format(row.createdAt),
      what: parts.length > 3 ? `${parts.slice(0, 3).join(", ")} and ${parts.length - 3} more` : parts.join(", "),
      who: name(row.assignments[0]?.employee) ?? issue?.recipientAsset?.assetNumber ?? name(issue?.recipientEmployee) ?? issue?.recipientDepartment?.name ?? null,
      undone: row.undoneAt !== null,
    };
  });
}
