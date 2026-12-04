import { prisma } from "@/lib/prisma";
import { goneFromAvailability, type NotificationRef as Ref } from "@/src/modules/notifications/lib/gone-notifications";

/**
 * Notifications whose subject no longer exists for this person: deleted
 * (soft-deleted cases, help requests, expense claims, policies, people
 * added in error, and anything about such a person), removed (a
 * deleted draft pay run, an erased conversation) or a conversation they
 * deleted for themselves. Hidden from the bell, the counts and the
 * Notifications page at read time. Nothing is deleted or changed in the
 * database, so the audit history stays whole.
 */


/** For each related type: of these ids, which can still be opened by this user. */
type AvailabilityCheck = (ids: string[], userId: string) => Promise<Iterable<string>>;

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
/** About a person who still exists: not deleted as added in error (v0.51.0). */
const LIVE = { deletedAt: null } as const;
const sel = { id: true } as const;


export const AVAILABILITY_CHECKS: Record<string, AvailabilityCheck> = {
  // Soft-deleted ("made in error") records.
  EmployeeCase: async (list) => ids(await prisma.employeeCase.findMany({ where: { id: { in: list }, deletedAt: null, employee: LIVE }, select: sel })),
  HelpDeskTicket: async (list) => ids(await prisma.helpDeskTicket.findMany({ where: { id: { in: list }, deletedAt: null }, select: sel })),
  ExpenseClaim: async (list) => ids(await prisma.expenseClaim.findMany({ where: { id: { in: list }, deletedAt: null, employee: LIVE }, select: sel })),
  Policy: async (list) => ids(await prisma.policy.findMany({ where: { id: { in: list }, deletedAt: null }, select: sel })),
  // A conversation erased, or deleted by this person for themselves.
  MessageConversation: async (list, userId) =>
    (await prisma.messageParticipant.findMany({
      where: { conversationId: { in: list }, userId, leftAt: null },
      select: { conversationId: true },
    })).map((p) => p.conversationId),
  // Removed outright when deleted (e.g. a draft pay run, a discarded draft).
  PayRun: async (list) => ids(await prisma.payRun.findMany({ where: { id: { in: list } }, select: sel })),
  Payslip: async (list) => ids(await prisma.payslip.findMany({ where: { id: { in: list }, employee: LIVE }, select: sel })),
  LeaveRequest: async (list) => ids(await prisma.leaveRequest.findMany({ where: { id: { in: list }, employee: LIVE }, select: sel })),
  EmploymentContract: async (list) => ids(await prisma.employmentContract.findMany({ where: { id: { in: list }, employee: LIVE }, select: sel })),
  // board-allowed: existence check only (no employee data read); Board payees get notifications too
  Employee: async (list) => ids(await prisma.employee.findMany({ where: { id: { in: list }, deletedAt: null }, select: sel })),
  Asset: async (list) => ids(await prisma.asset.findMany({ where: { id: { in: list } }, select: sel })),
  RecordDraft: async (list) => ids(await prisma.recordDraft.findMany({ where: { id: { in: list } }, select: sel })),
  EmployeeChangeRequest: async (list) => {
    // No relation to Employee on this model: check the person separately.
    // board-allowed: existence check only (no employee data read)
    const rows = await prisma.employeeChangeRequest.findMany({ where: { id: { in: list } }, select: { id: true, employeeId: true } });
    const live = new Set(ids(await prisma.employee.findMany({ where: { id: { in: rows.map((r) => r.employeeId) }, deletedAt: null }, select: sel })));
    return rows.filter((r) => live.has(r.employeeId)).map((r) => r.id);
  },
  EmployeeCorrespondence: async (list) => ids(await prisma.employeeCorrespondence.findMany({ where: { id: { in: list }, employee: LIVE }, select: sel })),
  EmployeeFileUpdateRequest: async (list) => ids(await prisma.employeeFileUpdateRequest.findMany({ where: { id: { in: list }, employee: LIVE }, select: sel })),
  EmployeePayrollStatutoryOverride: async (list) => ids(await prisma.employeePayrollStatutoryOverride.findMany({ where: { id: { in: list }, employee: LIVE }, select: sel })),
  AchPaymentBatch: async (list) => ids(await prisma.achPaymentBatch.findMany({ where: { id: { in: list } }, select: sel })),
  PerformanceAppraisal: async (list) => ids(await prisma.performanceAppraisal.findMany({ where: { id: { in: list } }, select: sel })),
};

/** Ids of this person's (not dismissed) notifications whose subject is gone. */
export async function goneNotificationIds(userId: string): Promise<string[]> {
  const rows = await prisma.notificationRecipient.findMany({
    where: { userId, status: { not: "DISMISSED" }, notification: { relatedType: { in: Object.keys(AVAILABILITY_CHECKS) } } },
    select: { notificationId: true, notification: { select: { relatedType: true, relatedId: true } } },
    take: 2000,
  });
  const refs: Ref[] = rows.map((r) => ({ notificationId: r.notificationId, relatedType: r.notification.relatedType, relatedId: r.notification.relatedId }));
  const byType = new Map<string, Set<string>>();
  for (const ref of refs) {
    if (!ref.relatedType || !ref.relatedId) continue;
    let set = byType.get(ref.relatedType);
    if (!set) byType.set(ref.relatedType, (set = new Set()));
    set.add(ref.relatedId);
  }
  const available = new Map<string, Set<string>>();
  await Promise.all(
    [...byType].map(async ([type, idSet]) => {
      const check = AVAILABILITY_CHECKS[type];
      if (!check) return;
      available.set(type, new Set(await check([...idSet], userId)));
    }),
  );
  return goneFromAvailability(refs, available);
}
