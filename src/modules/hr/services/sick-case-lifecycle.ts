/**
 * Reviews, closing and reopening a sick leave case (extended sick leave,
 * step 7). Each is a case event, so the case keeps its own history; the
 * requests, days and decisions are not touched.
 */

import { prisma } from "@/lib/prisma";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { closeRefusal } from "@/src/modules/hr/lib/sick-case-alerts";
import { daysBetween, isoDay, undecidedStretches } from "@/src/modules/hr/lib/sick-decision-rules";
import { loadCaseDecisionContext } from "@/src/modules/hr/services/sick-decision-subject";
import { leaveCountsForPay } from "@/src/modules/hr/lib/leave-counts-for-pay";

const cleanNote = (value: string | null | undefined) => value?.trim().slice(0, 500) || null;

/** Logs a review of the case; the next one falls due from it. */
export async function recordSickCaseReview(actor: Actor, input: { caseId: string; note: string | null }): Promise<Result> {
  const note = cleanNote(input.note);
  if (!note) return refuse("Say what the review found, for example the next step agreed.");
  const sickCase = await prisma.sickCase.findFirst({ where: { id: input.caseId, organizationId: actor.organizationId }, select: { id: true, caseNumber: true, status: true, employeeId: true } });
  if (!sickCase) return refuse("We couldn't find this case. Refresh the page.");
  if (sickCase.status === "CLOSED") return refuse("This case is closed. Reopen it to review it.");
  await prisma.$transaction(async (tx) => {
    await tx.sickCaseEvent.create({ data: { caseId: sickCase.id, kind: "REVIEWED", note, byUserId: actor.userId } });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "UPDATE",
      entityType: "SickCase", entityId: sickCase.id,
      description: `Reviewed sick leave case ${sickCase.caseNumber}.`,
      newValues: { employeeId: sickCase.employeeId, event: "REVIEWED" },
      ...actor.audit,
    });
  });
  return { ok: true, message: "Review recorded. The next one falls due from today." };
}

/** Closes a case once its last sick day is past and nothing waits or is undecided. */
export async function closeSickCase(actor: Actor, input: { caseId: string; reason: string | null; today: string }): Promise<Result> {
  const reason = cleanNote(input.reason);
  if (!reason) return refuse("Give a reason for closing, for example “Back at work”.");
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "sick-case", input.caseId);
    const context = await loadCaseDecisionContext(tx, actor.organizationId, input.caseId);
    if (!context) return refuse("We couldn't find this case. Refresh the page.");
    const { sickCase, ranges, decided } = context;
    const waiting = await tx.sickCaseDecision.count({ where: { caseId: sickCase.id, status: "PENDING" } });
    const undecidedDays = undecidedStretches(ranges, decided).reduce((sum, s) => sum + daysBetween(s.from, s.to), 0);
    const problem = closeRefusal({ status: sickCase.status, undecidedDays, decisionWaiting: waiting > 0 });
    if (problem) return refuse(problem);
    const lastDay = sickCase.requests.filter((r) => leaveCountsForPay(r.status)).reduce<string | null>((last, r) => (!last || isoDay(r.endDate) > last ? isoDay(r.endDate) : last), null);
    if (lastDay && lastDay >= input.today) return refuse(`The sick leave goes on to ${lastDay}. Close the case after the last day.`);
    await tx.sickCase.update({ where: { id: sickCase.id }, data: { status: "CLOSED", closedAt: new Date(), closedByUserId: actor.userId, closeReason: reason } });
    await tx.sickCaseEvent.create({ data: { caseId: sickCase.id, kind: "CLOSED", note: reason, byUserId: actor.userId } });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "UPDATE",
      entityType: "SickCase", entityId: sickCase.id,
      description: `Closed sick leave case ${sickCase.caseNumber}.`,
      oldValues: { status: sickCase.status },
      newValues: { employeeId: sickCase.employeeId, status: "CLOSED", reason },
      ...actor.audit,
    });
    return { ok: true, message: "Closed. A later sick request starts a new case." };
  });
}

/** Reopens a closed case, unless the person already has another one open. */
export async function reopenSickCase(actor: Actor, input: { caseId: string; reason: string | null }): Promise<Result> {
  const reason = cleanNote(input.reason);
  if (!reason) return refuse("Give a reason for reopening.");
  return prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "sick-case", input.caseId);
    const sickCase = await tx.sickCase.findFirst({ where: { id: input.caseId, organizationId: actor.organizationId }, select: { id: true, caseNumber: true, status: true, employeeId: true } });
    if (!sickCase) return refuse("We couldn't find this case. Refresh the page.");
    if (sickCase.status !== "CLOSED") return refuse("This case is already open.");
    const other = await tx.sickCase.findFirst({ where: { organizationId: actor.organizationId, employeeId: sickCase.employeeId, status: { not: "CLOSED" }, id: { not: sickCase.id } }, select: { caseNumber: true } });
    if (other) return refuse(`${other.caseNumber} is open for this person. Close it first, so only one case is open at a time.`);
    await tx.sickCase.update({ where: { id: sickCase.id }, data: { status: "OPEN", closedAt: null, closedByUserId: null, closeReason: null } });
    await tx.sickCaseEvent.create({ data: { caseId: sickCase.id, kind: "REOPENED", note: reason, byUserId: actor.userId } });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "UPDATE",
      entityType: "SickCase", entityId: sickCase.id,
      description: `Reopened sick leave case ${sickCase.caseNumber}.`,
      oldValues: { status: "CLOSED" },
      newValues: { employeeId: sickCase.employeeId, status: "OPEN", reason },
      ...actor.audit,
    });
    return { ok: true, message: "Reopened. Sick requests that continue the absence join it again." };
  });
}
