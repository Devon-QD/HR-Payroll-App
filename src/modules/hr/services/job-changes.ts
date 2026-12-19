/**
 * Planned changes of position. Proposed by one person, approved by another,
 * and put into effect on their own day, so nobody is moved early and the
 * earlier position stays on record. The move itself is made by
 * `assignEmployeeToPosition`, as it always was.
 */
import { NotificationSeverity, type EmployeeAssignmentType, type Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { recheckOpenWorkflows } from "@/src/modules/governance/services/engine";
import { refreshLeaveCover } from "@/src/modules/governance/services/leave-checks";
import { wouldCreateReportingLoop } from "@/src/modules/governance/lib/rules";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { cannotDecide, isDay, jobChangeProblem, kindLabel, placementOf, type ImpactRow, type JobChangeInput, type JobChangeKind } from "@/src/modules/hr/lib/job-change";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { AssignEmployeeError, assignEmployeeToPosition, syncAssignedEmployeeAccessRoles } from "@/src/modules/hr/services/assign-employee-to-position";
import type { LifecycleActor } from "@/src/modules/hr/services/lifecycle-tasks";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

type Tx = Prisma.TransactionClient;
export type JobChangeResult = { ok: true; message: string; id: string } | { ok: false; message: string };

const OPEN = ["PROPOSED", "APPROVED"];
const WORKING = ["ACTIVE", "ON_LEAVE", "SUSPENDED"] as ("ACTIVE" | "ON_LEAVE" | "SUSPENDED")[];
const PERMISSION = "people.manage";
const ACCESS_PROBLEM = "They have moved, but their access in the app could not be changed yet. It is tried again every 15 minutes.";
const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const refuse = (message: string): { ok: false; message: string } => ({ ok: false, message });
class Refused extends Error {}
const TX = { maxWait: 10_000, timeout: 30_000 };
const NO_REQUEST = { ipAddress: null, userAgent: null, clientHostName: null };

export const jobChangeHref = (employeeId: string, id: string) => `/people/employees/${employeeId}/job-changes/${id}`;

const changeSelect = {
  include: { employee: { select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true, positionId: true, departmentId: true, employmentStatus: true, deletedAt: true, isArchived: true } } },
} satisfies Prisma.EmployeeJobChangeDefaultArgs;
type Change = Prisma.EmployeeJobChangeGetPayload<typeof changeSelect>;
const nameOf = (p: { firstName: string; lastName: string; preferredName: string | null }) => `${p.preferredName?.trim() || p.firstName} ${p.lastName}`.trim();
const lockPerson = (tx: Tx, employeeId: string) => lockAdvisoryXact(tx, "job-change", employeeId);

function log(tx: Tx, actor: { userId: string | null; organizationId: string; audit?: LifecycleActor["audit"] | null }, input: { id: string; action: string; description: string; before?: Prisma.InputJsonObject; after?: Prisma.InputJsonObject }) {
  return recordAuditEvent(tx, { ...(actor.audit ?? {}), userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: input.action, entityType: "EmployeeJobChange", entityId: input.id, description: input.description, oldValues: input.before ?? null, newValues: input.after ?? null });
}

/** Does it fit the person and the organisation as they are now? Checked when proposed, approved and applied. */
async function misfit(tx: Tx, organizationId: string, employee: Change["employee"], seat: { placement: string; toDepartmentId: string; toPositionId: string | null; reportsToPositionId: string | null; effectiveFrom: Date; effectiveTo: Date | null }): Promise<string | null> {
  const who = nameOf(employee);
  if (employee.deletedAt || employee.isArchived || !(WORKING as string[]).includes(employee.employmentStatus)) return `${who} no longer works here.`;
  const [department, positions, current, beside, leaving] = await Promise.all([
    tx.department.findFirst({ where: { id: seat.toDepartmentId, organizationId, isActive: true }, select: { id: true } }),
    tx.position.findMany({ where: { department: { organizationId } }, select: { id: true, title: true, departmentId: true, isActive: true, reportsToPositionId: true } }),
    tx.employeeAssignment.findFirst({ where: { employeeId: employee.id, isCurrent: true }, select: { startDate: true } }),
    seat.toPositionId ? tx.employeeAssignment.findFirst({ where: { employeeId: employee.id, isSecondary: true, positionId: seat.toPositionId, OR: [{ endDate: null }, { endDate: { gte: seat.effectiveFrom } }], ...(seat.effectiveTo ? { startDate: { lte: seat.effectiveTo } } : {}) }, select: { id: true } }) : null,
    tx.employeeOffboardingCase.findFirst({ where: { employeeId: employee.id, status: { in: ["OPEN", "CLEARED"] }, OR: [{ lastWorkingDate: null }, { lastWorkingDate: { lt: seat.effectiveFrom } }] }, select: { lastWorkingDate: true } }),
  ]);
  if (leaving) return `${who} is leaving${leaving.lastWorkingDate ? `; their last day is ${formatDisplayDate(leaving.lastWorkingDate)}` : ""}. Cancel the exit first if they are staying.`;
  if (!department) return "That department is not in use.";
  const byId = new Map(positions.map((p) => [p.id, p]));
  const to = seat.toPositionId ? byId.get(seat.toPositionId) : null;
  if (seat.toPositionId && (!to || !to.isActive || to.departmentId !== department.id)) return "That position is not in use in that department.";
  if (seat.placement === "BESIDE") return employee.positionId === seat.toPositionId ? `${who} already holds that position.` : beside ? `${who} already holds that position for some of those days.` : null;
  if (employee.positionId === seat.toPositionId && employee.departmentId === seat.toDepartmentId) return `${who} is already in that position.`;
  if (current && seat.effectiveFrom < current.startDate) return `${who} has been in the current position since ${formatDisplayDate(current.startDate)}. Choose a later day.`;
  if (seat.reportsToPositionId) {
    const line = byId.get(seat.reportsToPositionId);
    if (!to || !line || !line.isActive) return "The position they would answer to is not in use.";
    if (line.id === to.id || wouldCreateReportingLoop(byId, to.id, line.id)) return "They can't answer to that position, because it answers to theirs.";
  }
  return null;
}

/** Others who could approve: anyone but the proposer and the person it is about. */
export async function otherDeciders(organizationId: string, proposerUserId: string, employeeId: string) {
  const [users, subject] = await Promise.all([findUsersWithPermission(organizationId, PERMISSION), prisma.user.findFirst({ where: { organizationId, employeeId }, select: { id: true } })]);
  return users.filter((u) => u.id !== proposerUserId && u.id !== subject?.id);
}

const isDuplicate = (error: unknown) => (error as { code?: string } | null)?.code === "P2002";

export async function proposeJobChange(actor: LifecycleActor, input: JobChangeInput, today = todayIsoDate()): Promise<JobChangeResult> {
  const wrong = jobChangeProblem(input, today);
  if (wrong) return refuse(wrong);
  if (input.employeeId === actor.employeeId) return refuse("You can't change your own position. Ask someone else in HR.");
  const { organizationId } = actor;
  const placement = placementOf(input.kind as JobChangeKind);
  const seat = {
    placement, toDepartmentId: input.departmentId, toPositionId: input.positionId || null,
    reportsToPositionId: placement === "MOVE" ? input.reportsToPositionId || null : null,
    effectiveFrom: at(input.effectiveFrom), effectiveTo: placement === "BESIDE" ? at(input.effectiveTo) : null,
  };
  let saved: Change;
  try {
    saved = await prisma.$transaction(async (tx) => {
      await lockPerson(tx, input.employeeId);
      const employee = await tx.employee.findFirst({ where: { id: input.employeeId, organizationId, AND: staffOnlyEmployeeWhere() }, select: changeSelect.include.employee.select });
      if (!employee) throw new Refused("We couldn't find this person. Their record may have been deleted — refresh the page.");
      const problem = await misfit(tx, organizationId, employee, seat);
      if (problem) throw new Refused(problem);
      const row = await tx.employeeJobChange.create({
        data: { organizationId, employeeId: employee.id, kind: input.kind, ...seat, fromDepartmentId: employee.departmentId, fromPositionId: employee.positionId, referenceNumber: input.referenceNumber || null, reason: input.reason, notes: input.notes || null, proposedByUserId: actor.userId },
        ...changeSelect,
      });
      await log(tx, actor, { id: row.id, action: "PROPOSE", description: `${kindLabel(row.kind)} proposed for ${employee.employeeNumber} — ${nameOf(employee)}, from ${input.effectiveFrom}.`, after: { employeeId: employee.id, kind: row.kind, placement, effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo || null, toDepartmentId: seat.toDepartmentId, toPositionId: seat.toPositionId, reportsToPositionId: seat.reportsToPositionId, reason: input.reason } });
      return row;
    }, TX);
  } catch (error) {
    if (error instanceof Refused) return refuse(error.message);
    if (isDuplicate(error)) return refuse(placement === "MOVE" ? "A move is already planned for them. Cancel that one first." : "That position is already planned for them. Cancel that one first.");
    throw error;
  }
  const others = await otherDeciders(organizationId, actor.userId, saved.employeeId);
  await tell(saved, others.map((u) => u.id), "A job change needs your approval", `${kindLabel(saved.kind)} for ${nameOf(saved.employee)} from ${formatDisplayDate(saved.effectiveFrom)}.`);
  return { ok: true, id: saved.id, message: others.length ? "Sent for approval. Nothing changes until someone else approves it." : "Saved. Nobody else can approve it, so check it and approve it yourself." };
}

async function tell(change: Change, userIds: (string | null)[], title: string, message: string, severity: NotificationSeverity = NotificationSeverity.INFORMATION) {
  const recipients = [...new Set(userIds.filter((id): id is string => Boolean(id)))].map((userId) => ({ userId, sendEmail: false }));
  if (!recipients.length) return;
  await createSystemNotification({ title, message, severity, moduleKey: "hr", actionUrl: jobChangeHref(change.employeeId, change.id), relatedType: "EmployeeJobChange", relatedId: change.id, recipients }).catch((error) => console.error("[job change] nobody was told:", error));
}

/** Approve or decline. `seen` is the version of the proposal they were looking at. */
export async function decideJobChange(actor: LifecycleActor, input: { id: string; approve: boolean; note: string; seen: string }, impact: ImpactRow[], today = todayIsoDate()): Promise<JobChangeResult> {
  const { organizationId } = actor;
  const found = await prisma.employeeJobChange.findFirst({ where: { id: input.id, organizationId }, ...changeSelect });
  if (!found) return refuse("We couldn't find this job change. It may have been deleted — refresh the page.");
  if (!input.approve && input.note.length < 5) return refuse("Say why it is declined.");
  const others = await otherDeciders(organizationId, found.proposedByUserId, found.employeeId);
  const barred = cannotDecide({ userId: actor.userId, employeeId: actor.employeeId }, found, others.length > 0);
  if (barred) return refuse(barred);
  const alone = actor.userId === found.proposedByUserId;
  try {
    await prisma.$transaction(async (tx) => {
      await lockPerson(tx, found.employeeId);
      const row = await tx.employeeJobChange.findUniqueOrThrow({ where: { id: found.id }, ...changeSelect });
      if (row.status !== "PROPOSED") throw new Refused("Someone has already decided on this.");
      if (row.updatedAt.toISOString() !== input.seen) throw new Refused("This has changed since you opened it. Look at it again.");
      if (input.approve) {
        const problem = stale(row) ?? (await misfit(tx, organizationId, row.employee, row)) ?? (row.effectiveTo && iso(row.effectiveTo) < today ? "Its last day has passed." : null);
        if (problem) throw new Refused(`${problem} Decline it, and propose it again if it is still wanted.`);
      }
      await tx.employeeJobChange.update({ where: { id: row.id }, data: { status: input.approve ? "APPROVED" : "DECLINED", decidedByUserId: actor.userId, decidedAt: new Date(), decisionNote: input.note || null, ...(input.approve ? { impact: impact as unknown as Prisma.InputJsonValue } : {}) } });
      await log(tx, actor, {
        id: row.id, action: input.approve ? "APPROVE" : "DECLINE", before: { status: "PROPOSED" }, after: { status: input.approve ? "APPROVED" : "DECLINED", note: input.note || null, sameAsProposer: alone },
        description: `${kindLabel(row.kind)} for ${row.employee.employeeNumber} — ${nameOf(row.employee)} was ${input.approve ? "approved" : "declined"}${alone ? " by the person who proposed it, because nobody else could" : ""}.`,
      });
    }, TX);
  } catch (error) {
    if (error instanceof Refused) return refuse(error.message);
    throw error;
  }
  const name = nameOf(found.employee);
  if (!alone) await tell(found, [found.proposedByUserId], input.approve ? "Your job change was approved" : "Your job change was declined", `${kindLabel(found.kind)} for ${name}.${input.note ? ` ${input.note}` : ""}`);
  if (!input.approve) return { ok: true, id: found.id, message: "Declined. Nothing has changed." };
  if (iso(found.effectiveFrom) > today) return { ok: true, id: found.id, message: `Approved. It takes effect on ${formatDisplayDate(found.effectiveFrom)}.` };
  const outcome = await applyJobChange(found.id, today);
  return outcome === "APPLIED" ? { ok: true, id: found.id, message: "Approved, and in effect now." } : { ok: true, id: found.id, message: "Approved, but it could not take effect. The reason is on this page." };
}

const stale = (change: Change) => (change.placement === "MOVE" && (change.employee.positionId !== change.fromPositionId || change.employee.departmentId !== change.fromDepartmentId) ? `${nameOf(change.employee)} has changed position since this was proposed.` : null);

export async function cancelJobChange(actor: LifecycleActor, input: { id: string; reason: string }): Promise<JobChangeResult> {
  if (input.reason.length < 5) return refuse("Say why it is cancelled.");
  const found = await prisma.employeeJobChange.findFirst({ where: { id: input.id, organizationId: actor.organizationId }, ...changeSelect });
  if (!found) return refuse("We couldn't find this job change. It may have been deleted — refresh the page.");
  if (found.employeeId === actor.employeeId) return refuse("This is about you, so someone else has to do it.");
  const done = await prisma.$transaction(async (tx) => {
    await lockPerson(tx, found.employeeId);
    const { count } = await tx.employeeJobChange.updateMany({ where: { id: found.id, status: { in: OPEN } }, data: { status: "CANCELLED", cancelledByUserId: actor.userId, cancelledAt: new Date(), cancelReason: input.reason, problem: null } });
    if (count) await log(tx, actor, { id: found.id, action: "CANCEL", description: `${kindLabel(found.kind)} for ${found.employee.employeeNumber} — ${nameOf(found.employee)} was cancelled before it took effect. ${input.reason}`, before: { status: found.status }, after: { status: "CANCELLED" } });
    return count === 1;
  }, TX);
  if (!done) return refuse("It has already taken effect or been closed.");
  await tell(found, [found.proposedByUserId, found.decidedByUserId].filter((id) => id !== actor.userId), "A job change was cancelled", `${kindLabel(found.kind)} for ${nameOf(found.employee)}. ${input.reason}`);
  return { ok: true, id: found.id, message: "Cancelled. Nothing has changed." };
}

/** Put one approved change into effect. Safe to call twice: only the first does anything. */
export async function applyJobChange(id: string, today = todayIsoDate()): Promise<"APPLIED" | "STOPPED" | "NOTHING"> {
  const first = await prisma.employeeJobChange.findUnique({ where: { id }, select: { employeeId: true } });
  if (!first) return "NOTHING";
  const stop = async (reason: string) => {
    const row = await prisma.employeeJobChange.findUniqueOrThrow({ where: { id }, ...changeSelect });
    // Two runs at once: only the one that writes it tells anyone.
    const { count } = await prisma.employeeJobChange.updateMany({ where: { id, status: "APPROVED", OR: [{ problem: null }, { problem: { not: reason } }] }, data: { problem: reason } });
    if (count) await tell(row, [row.proposedByUserId, row.decidedByUserId], "A job change could not take effect", `${kindLabel(row.kind)} for ${nameOf(row.employee)}. ${reason}`, NotificationSeverity.WARNING);
    return "STOPPED" as const;
  };
  let applied: Change | null;
  try {
    applied = await prisma.$transaction(async (tx) => {
      await lockPerson(tx, first.employeeId);
      const row = await tx.employeeJobChange.findUniqueOrThrow({ where: { id }, ...changeSelect });
      if (row.status !== "APPROVED" || iso(row.effectiveFrom) > today) return null;
      const problem = stale(row) ?? (await misfit(tx, row.organizationId, row.employee, row)) ?? (row.effectiveTo && iso(row.effectiveTo) < today ? "Its last day has already passed." : null);
      if (problem) throw new Refused(problem);
      let assignmentId: string;
      if (row.placement === "MOVE") {
        assignmentId = (await assignEmployeeToPosition({ employeeId: row.employeeId, departmentId: row.toDepartmentId, positionId: row.toPositionId, assignmentType: row.kind as EmployeeAssignmentType, startDate: row.effectiveFrom, reportsToPositionId: row.reportsToPositionId, referenceNumber: row.referenceNumber, reason: row.reason, notes: row.notes, actorUserId: row.decidedByUserId!, audit: NO_REQUEST }, tx)).assignmentId;
        // Someone who was acting in it now holds it for good.
        const before = new Date(row.effectiveFrom.getTime() - 86_400_000);
        const acting = await tx.employeeAssignment.findMany({ where: { employeeId: row.employeeId, isSecondary: true, positionId: row.toPositionId ?? "-", startDate: { lt: row.effectiveFrom }, OR: [{ endDate: null }, { endDate: { gt: before } }] }, select: { id: true, endDate: true } });
        for (const seat of acting) {
          await tx.employeeAssignment.update({ where: { id: seat.id }, data: { endDate: before } });
          await tx.employeeJobChange.updateMany({ where: { appliedAssignmentId: seat.id }, data: { effectiveTo: before } });
          await log(tx, { userId: null, organizationId: row.organizationId, audit: null }, { id, action: "END", description: "Their time acting in the position ended, because it is now their own.", before: { assignmentId: seat.id, endDate: seat.endDate && iso(seat.endDate) }, after: { endDate: iso(before) } });
        }
      } else {
        // Their own position is untouched. This one ends by itself.
        assignmentId = (await tx.employeeAssignment.create({ data: { employeeId: row.employeeId, departmentId: row.toDepartmentId, positionId: row.toPositionId, assignmentType: row.kind as EmployeeAssignmentType, startDate: row.effectiveFrom, endDate: row.effectiveTo, isCurrent: false, isSecondary: true, isActing: row.kind === "ACTING_APPOINTMENT", referenceNumber: row.referenceNumber, reason: row.reason, notes: row.notes } })).id;
      }
      await tx.employeeJobChange.update({ where: { id }, data: { status: "APPLIED", appliedAt: new Date(), appliedAssignmentId: assignmentId, problem: null } });
      await log(tx, { userId: null, organizationId: row.organizationId, audit: null }, { id, action: "APPLY", description: `${kindLabel(row.kind)} for ${row.employee.employeeNumber} — ${nameOf(row.employee)} took effect.`, before: { positionId: row.fromPositionId, departmentId: row.fromDepartmentId }, after: { positionId: row.toPositionId, departmentId: row.toDepartmentId, assignmentId } });
      return row;
    }, TX);
  } catch (error) {
    if (error instanceof Refused || error instanceof AssignEmployeeError) return stop(error.message);
    throw error;
  }
  if (!applied) return "NOTHING";
  if (applied.placement === "MOVE") await syncAccess(id, applied.employeeId);
  await settleOrganization(applied.organizationId, "Someone's position changed.");
  return "APPLIED";
}

async function syncAccess(id: string, employeeId: string): Promise<boolean> {
  try {
    await syncAssignedEmployeeAccessRoles(employeeId);
    await prisma.employeeJobChange.updateMany({ where: { id, problem: ACCESS_PROBLEM }, data: { problem: null } });
    return true;
  } catch (error) {
    console.error(`[job change] access for ${id} was not changed:`, error);
    await prisma.employeeJobChange.update({ where: { id }, data: { problem: ACCESS_PROBLEM } });
    return false;
  }
}

/** Open requests and signing cover look at who holds what now. The daily check does the same if this fails. */
async function settleOrganization(organizationId: string, reason: string) {
  try {
    await recheckOpenWorkflows({ organizationId, reason });
    await refreshLeaveCover();
  } catch (error) {
    console.error("[job change] open requests were not checked again:", error);
  }
}

/** For the scheduler. One that can't be applied stays approved, says why, and is tried again. */
export async function applyDueJobChanges(today = todayIsoDate()): Promise<{ due: number; applied: number; stopped: number; failed: number }> {
  const [due, unsynced] = await Promise.all([
    prisma.employeeJobChange.findMany({ where: { status: "APPROVED", effectiveFrom: { lte: at(today) } }, orderBy: { effectiveFrom: "asc" }, select: { id: true } }),
    prisma.employeeJobChange.findMany({ where: { status: "APPLIED", problem: ACCESS_PROBLEM }, select: { id: true, employeeId: true } }),
  ]);
  const result = { due: due.length, applied: 0, stopped: 0, failed: 0 };
  for (const { id } of due) {
    try {
      const outcome = await applyJobChange(id, today);
      if (outcome === "APPLIED") result.applied += 1;
      if (outcome === "STOPPED") result.stopped += 1;
    } catch (error) {
      result.failed += 1;
      console.error(`[job change] ${id} could not take effect:`, error);
    }
  }
  for (const { id, employeeId } of unsynced) if (!(await syncAccess(id, employeeId))) result.failed += 1;
  return result;
}

/** End an extra position before its last day. They hold it up to and including `lastDay`. */
export async function endExtraSeat(actor: LifecycleActor, input: { id: string; lastDay: string; reason: string }, today = todayIsoDate()): Promise<JobChangeResult> {
  const row = await prisma.employeeJobChange.findFirst({ where: { id: input.id, organizationId: actor.organizationId, placement: "BESIDE", status: "APPLIED" }, ...changeSelect });
  if (!row?.appliedAssignmentId || !row.effectiveTo) return refuse("We couldn't find this extra position. It may have been deleted — refresh the page.");
  if (row.employeeId === actor.employeeId) return refuse("This is about you, so someone else has to do it.");
  if (input.reason.length < 5) return refuse("Give the reason.");
  const yesterday = iso(new Date(at(today).getTime() - 86_400_000));
  // Yesterday ends it now. What they signed on earlier days stays valid.
  const earliest = iso(row.effectiveFrom) > yesterday ? iso(row.effectiveFrom) : yesterday;
  if (!isDay(input.lastDay) || input.lastDay < earliest) return refuse(`The last day can't be earlier than ${formatDisplayDate(earliest)}.`);
  if (input.lastDay >= iso(row.effectiveTo)) return refuse(`It already ends on ${formatDisplayDate(row.effectiveTo)}. To go on for longer, propose a new one.`);
  const done = await prisma.$transaction(async (tx) => {
    await lockPerson(tx, row.employeeId);
    const { count } = await tx.employeeAssignment.updateMany({ where: { id: row.appliedAssignmentId!, isSecondary: true, endDate: row.effectiveTo }, data: { endDate: at(input.lastDay) } });
    if (count !== 1) return false;
    await tx.employeeJobChange.update({ where: { id: row.id }, data: { effectiveTo: at(input.lastDay) } });
    await log(tx, actor, { id: row.id, action: "END_EARLY", description: `${kindLabel(row.kind)} for ${row.employee.employeeNumber} — ${nameOf(row.employee)} ends early. ${input.reason}`, before: { effectiveTo: iso(row.effectiveTo!) }, after: { effectiveTo: input.lastDay } });
    return true;
  }, TX);
  if (!done) return refuse("It was already changed somewhere else. Refresh to see.");
  if (input.lastDay < today) await settleOrganization(actor.organizationId, "Someone stopped holding an extra position.");
  return { ok: true, id: row.id, message: input.lastDay < today ? "Ended. Their own position did not change." : `It ends after ${formatDisplayDate(input.lastDay)}.` };
}
