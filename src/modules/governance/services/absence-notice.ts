/** Reporting an absence and taking the report back. */
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { todayIsoDate } from "@/src/lib/today";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { ABSENCE_NOTICE, NOTICE_KINDS, NOTICE_TYPE, type NoticeKind } from "@/src/modules/governance/services/absence-notice-subject";
import { cancelWorkflow, startWorkflow, WorkflowRefusal } from "@/src/modules/governance/services/engine";
import { ownWorkflow } from "@/src/modules/governance/services/leave-change";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { loadPublished } from "@/src/modules/governance/services/templates";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";

const DAY = 86_400_000;
/** Enough to report yesterday's absence, or one known a few days ahead. Longer ahead is leave. */
const BACK = 14, AHEAD = 14, LONGEST = 60;

/** Offered only where someone chose a workflow for it. */
export async function noticesOn(organizationId: string, now = new Date()): Promise<boolean> {
  if (!(await isGovernanceLive(organizationId))) return false;
  return (await prisma.governanceRule.count({ where: { organizationId, kind: "WORKFLOW", contextCode: NOTICE_TYPE, endedAt: null, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(now.getTime() - DAY) } }] } })) > 0;
}

export async function reportAbsence(actor: Actor, input: { employeeId: string; kind: string; from: Date | null; to: Date | null; note: string | null; now?: Date; today?: string }): Promise<Result<{ noticeId: string }>> {
  const now = input.now ?? new Date();
  const { from, to, employeeId } = input;
  if (!(NOTICE_KINDS as readonly string[]).includes(input.kind)) return refuse("Choose a reason.");
  if (!from) return refuse("Choose the first day.");
  const today = Date.parse(`${input.today ?? todayIsoDate()}T00:00:00.000Z`);
  if (from.getTime() < today - BACK * DAY) return refuse(`The first day can be up to ${BACK} days ago. Ask HR to record an older absence as leave.`);
  if (from.getTime() > today + AHEAD * DAY) return refuse("That is more than two weeks ahead. Apply for leave instead.");
  if (to && (to < from || to.getTime() > from.getTime() + LONGEST * DAY)) return refuse("Check the last day.");
  if (!(await isGovernanceLive(actor.organizationId))) return refuse("Absence notices are not in use yet. Apply for leave instead.");
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, organizationId: actor.organizationId, deletedAt: null, isArchived: false, employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] } }, select: { id: true } });
  if (!employee) return refuse("We couldn't find this employee. Their record may have been deleted — refresh the page.");
  const [org, published] = await Promise.all([loadOrgSnapshot(actor.organizationId), loadPublished(actor.organizationId)]);
  const workflow = ownWorkflow(org, published, employeeId, NOTICE_TYPE, now);
  if (!workflow) return refuse("Absence notices are not in use yet. Apply for leave instead.");
  if (workflow.status !== "FOUND") return refuse(`${workflow.message} Ask HR to set one.`);

  const until = to ?? from;
  let noticeId: string;
  try {
    noticeId = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "absence-notice", employeeId);
      const [notice, leave] = await Promise.all([
        tx.absenceNotice.findFirst({ where: { employeeId, status: { in: ["PENDING", "RECEIVED"] }, startDate: { lte: until }, OR: [{ lastDate: { gte: from } }, { lastDate: null, startDate: { gte: from } }] }, select: { id: true } }),
        tx.leaveRequest.findFirst({ where: { employeeId, status: { in: ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED", "APPROVED", "RECEIVED"] }, startDate: { lte: from }, endDate: { gte: until } }, select: { requestNumber: true } }),
      ]);
      if (notice) throw new WorkflowRefusal("This absence is already reported. Withdraw that notice first if it is wrong.");
      if (leave) throw new WorkflowRefusal(`Leave request ${leave.requestNumber ?? ""} already covers these days.`.replace("  ", " "));
      const row = await tx.absenceNotice.create({ data: { organizationId: actor.organizationId, employeeId, kind: input.kind as NoticeKind, startDate: from, lastDate: to, note: input.note, reportedByUserId: actor.userId, createdAt: now } });
      await tx.auditEvent.create({ data: { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "CREATE", entityType: ABSENCE_NOTICE, entityId: row.id, description: "Reported an absence.", newValues: { employeeId, kind: input.kind, from: from.toISOString(), to: to?.toISOString() ?? null }, ...actor.audit } });
      await startWorkflow(tx, { subjectType: ABSENCE_NOTICE, subjectId: row.id, definitionId: workflow.definitionId, startedByUserId: actor.userId, now });
      return row.id;
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (error instanceof WorkflowRefusal) return refuse(error.message);
    if ((error as { code?: string }).code === "P2002") return refuse("This absence is already reported.");
    throw error;
  }
  await deliverSoon(actor.organizationId);
  return { ok: true, noticeId, message: "Sent. Your office has been told." };
}

export async function withdrawNotice(actor: Actor, noticeId: string): Promise<Result> {
  const done = await prisma.$transaction(async (tx) => {
    const row = await tx.absenceNotice.findFirst({ where: { id: noticeId, organizationId: actor.organizationId, status: "PENDING" }, select: { id: true } });
    if (!row) return false;
    await cancelWorkflow(tx, { subjectType: ABSENCE_NOTICE, subjectId: row.id, actorUserId: actor.userId, comment: null });
    const closed = await tx.absenceNotice.updateMany({ where: { id: row.id, status: "PENDING" }, data: { status: "CANCELLED", closedAt: new Date() } });
    if (closed.count !== 1) throw new Error("The notice changed while it was being withdrawn.");
    await tx.auditEvent.create({ data: { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "CANCEL", entityType: ABSENCE_NOTICE, entityId: row.id, description: "Withdrew an absence notice.", ...actor.audit } });
    return true;
  }, { maxWait: 10_000, timeout: 30_000 });
  if (!done) return refuse("It is no longer waiting. Refresh to see the result.");
  await deliverSoon(actor.organizationId);
  return { ok: true, message: "Withdrawn." };
}
