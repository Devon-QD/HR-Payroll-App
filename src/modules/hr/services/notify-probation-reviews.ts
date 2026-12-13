import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { addDays } from "@/src/modules/hr/lib/probation-plan";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { resolveRecipientsByPermissions } from "@/src/modules/notifications/lib/resolve-notification-recipients";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** Tell the reviewer this many days before, then again every few days; HR once it is this late. */
const BEFORE = 7, LATE = 7, AGAIN = 3;

/** Reminds the reviewer of planned reviews, and HR when one is a week late or nobody can do it. */
export async function notifyProbationReviews(today = todayIsoDate()): Promise<{ considered: number; notified: number; escalated: number }> {
  const reviews = await prisma.probationReview.findMany({
    where: { completedAt: null, dueOn: { lte: at(addDays(today, BEFORE)) }, plan: { contract: { isCurrent: true, status: "ACTIVE", ...probationUndecidedWhere, employee: staffOnlyEmployeeWhere() } } },
    include: { plan: { select: { organizationId: true, reviewerUserId: true, contractId: true, contract: { select: { employee: { select: { id: true, firstName: true, lastName: true, user: { select: { id: true } } } } } } } } },
  });
  const active = new Set((await prisma.user.findMany({ where: { id: { in: reviews.map((r) => r.plan.reviewerUserId) }, isActive: true }, select: { id: true } })).map((u) => u.id));
  const hr = new Map<string, Awaited<ReturnType<typeof resolveRecipientsByPermissions>>>();
  const result = { considered: reviews.length, notified: 0, escalated: 0 };
  const send = async (reviewId: string, title: string, every: number, rest: { message: string; actionUrl: string; severity: NotificationSeverity; recipients: { userId: string }[] }) => {
    if (!rest.recipients.length || (await prisma.notification.findFirst({ where: { relatedType: "ProbationReview", relatedId: reviewId, title, createdAt: { gte: at(addDays(today, -every)) } }, select: { id: true } }))) return false;
    await createSystemNotification({ title, ...rest, moduleKey: "hr", relatedType: "ProbationReview", relatedId: reviewId, recipients: rest.recipients.map(({ userId }) => ({ userId, sendEmail: false })) });
    return true;
  };
  for (const r of reviews) {
    const { employee } = r.plan.contract;
    const name = `${employee.firstName} ${employee.lastName}`;
    const due = r.dueOn.toISOString().slice(0, 10);
    const canAct = active.has(r.plan.reviewerUserId);
    const late = due < today;
    if (canAct && (await send(r.id, `Probation review ${late ? "overdue" : "due soon"}: ${name}`, AGAIN, { message: `${r.label}, due ${formatDisplayDate(due)}.`, actionUrl: `/me/probation-reviews/${r.id}`, severity: late ? NotificationSeverity.WARNING : NotificationSeverity.INFORMATION, recipients: [{ userId: r.plan.reviewerUserId }] }))) result.notified += 1;
    if (canAct && due > addDays(today, -LATE)) continue;
    const { organizationId } = r.plan;
    if (!hr.has(organizationId)) hr.set(organizationId, await resolveRecipientsByPermissions(organizationId, ["people.manage", "contracts.manage"]));
    if (await send(r.id, `Probation review not done: ${name}`, LATE, {
      message: canAct ? `${r.label} was due ${formatDisplayDate(due)}.` : `${r.label} is due ${formatDisplayDate(due)}, but the reviewer has no active login. Choose someone else.`,
      actionUrl: `/people/employees/${employee.id}/contracts/${r.plan.contractId}/probation-plan`, severity: NotificationSeverity.WARNING, recipients: hr.get(organizationId)!.filter((u) => u.userId !== employee.user?.id),
    })) result.escalated += 1;
  }
  return result;
}
