import { prisma } from "@/lib/prisma";
import { userNames } from "@/src/lib/user-names";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { readUndoneApproval } from "@/src/modules/payroll/lib/gratuity-undo";

/** One approval of a gratuity: who gave it and, if it was undone, who did that and why. */
export type GratuityApproval = { steps: DidStep[]; reason: string | null };

type Settlement = { id: string; approvedAt: Date | null; approvedByUserId: string | null };

/** Every approval each gratuity has had, oldest first. Undone ones are read from the audit log. */
export async function getGratuityApprovals(settlements: readonly Settlement[]): Promise<Map<string, GratuityApproval[]>> {
  if (settlements.length === 0) return new Map();
  const events = await prisma.auditEvent.findMany({
    where: {
      entityType: "EmployeeGratuitySettlement",
      entityId: { in: settlements.map((row) => row.id) },
      newValues: { path: ["approvalUndone"], equals: true },
    },
    orderBy: { createdAt: "asc" },
    select: { entityId: true, userId: true, createdAt: true, oldValues: true, newValues: true },
  });
  const undone = events.flatMap((event) => {
    const read = readUndoneApproval(event);
    return read ? [{ settlementId: event.entityId, ...read }] : [];
  });
  const names = await userNames([
    ...settlements.map((row) => row.approvedByUserId),
    ...undone.flatMap((row) => [row.approvedByUserId, row.undoneByUserId]),
  ]);
  return new Map(
    settlements.map((row) => {
      const current = didSteps(names, [{ action: "Approved", userId: row.approvedByUserId, at: row.approvedAt }]);
      return [
        row.id,
        [
          ...undone
            .filter((entry) => entry.settlementId === row.id)
            .map((entry) => ({
              steps: didSteps(names, [
                { action: "Approved", userId: entry.approvedByUserId, at: entry.approvedAt },
                { action: "Approval undone", userId: entry.undoneByUserId, at: entry.undoneAt },
              ]),
              reason: entry.reason,
            })),
          ...(current.length > 0 ? [{ steps: current, reason: null }] : []),
        ],
      ];
    }),
  );
}
