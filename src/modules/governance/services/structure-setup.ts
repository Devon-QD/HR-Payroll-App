/** Classifications, staffing minimums and extra seats. Departments and positions keep their own services. */
import { prisma } from "@/lib/prisma";
import { dayFrom, dayNumber } from "@/src/modules/governance/lib/model";
import { audit, changing, refuse, type Actor, type Result, type Tx } from "@/src/modules/governance/services/shared";

export async function saveClassification(actor: Actor, input: { id?: string | null; code: string; name: string; grade?: string | null; managementLevel?: number | null }): Promise<Result> {
  const code = input.code.trim().toUpperCase().slice(0, 30), name = input.name.trim().slice(0, 120);
  if (!code || !name) return refuse("Give the classification a code and a name.");
  if (input.managementLevel != null && (!Number.isInteger(input.managementLevel) || input.managementLevel < 1 || input.managementLevel > 20)) return refuse("The management level is a number from 1 (top) to 20.");
  return changing(actor.organizationId, async (tx) => {
    const before = input.id ? await tx.jobClassification.findFirst({ where: { id: input.id, organizationId: actor.organizationId } }) : null;
    if (input.id && !before) return refuse("We couldn't find this classification. It may have been deleted — refresh the page.");
    if (await tx.jobClassification.findFirst({ where: { organizationId: actor.organizationId, code, ...(input.id ? { id: { not: input.id } } : {}) } })) return refuse("Another classification has this code.");
    const data = { code, name, grade: input.grade?.trim() || null, managementLevel: input.managementLevel ?? null };
    const row = before ? await tx.jobClassification.update({ where: { id: before.id }, data }) : await tx.jobClassification.create({ data: { ...data, organizationId: actor.organizationId } });
    await audit(tx, actor, { action: before ? "UPDATE" : "CREATE", entityType: "JobClassification", entityId: row.id, description: `${before ? "Changed" : "Added"} the classification "${name}".`, before, after: row });
    return { ok: true, message: "Saved." };
  });
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Switched off: it leaves the pickers; positions that have it keep it. */
export async function setClassificationActive(actor: Actor, input: { id: string; active: boolean }): Promise<Result> {
  return changing(actor.organizationId, async (tx) => {
    const row = await tx.jobClassification.findFirst({ where: { id: input.id, organizationId: actor.organizationId } });
    if (!row) return refuse("We couldn't find this classification. It may have been deleted — refresh the page.");
    if (row.isActive === input.active) return { ok: true, message: input.active ? "It is already on." : "It is already off." };
    await tx.jobClassification.update({ where: { id: row.id }, data: { isActive: input.active } });
    await audit(tx, actor, { action: input.active ? "ACTIVATE" : "DEACTIVATE", entityType: "JobClassification", entityId: row.id, description: `Switched ${input.active ? "on" : "off"} the classification "${row.name}".`, before: { isActive: row.isActive }, after: { isActive: input.active } });
    return { ok: true, message: input.active ? `"${row.name}" is back in the lists.` : `"${row.name}" is switched off. Positions that have it keep it.` };
  });
}

/** Plain reasons, with counts, why a classification cannot be deleted. */
async function classificationBlockers(tx: Tx, organizationId: string, id: string): Promise<string[]> {
  const [positions, rules, amounts] = await Promise.all([
    tx.position.count({ where: { jobClassificationId: id, department: { organizationId } } }),
    tx.governanceRule.count({ where: { organizationId, scopeType: "CLASSIFICATION", scopeId: id, endedAt: null } }),
    tx.employmentProfileAmount.count({ where: { jobClassificationId: id } }),
  ]);
  const out: string[] = [];
  if (positions) out.push(`Used by ${plural(positions, "position", "positions")}. Give them another classification first, or switch this one off.`);
  if (rules) out.push(`${plural(rules, "reporting or approval rule names", "reporting or approval rules name")} it. End them first.`);
  if (amounts) out.push("An employment profile sets days of leave by it, and past versions are kept. Switch it off instead.");
  return out;
}

/** Only while nothing uses it; otherwise switch it off. */
export async function deleteClassification(actor: Actor, id: string): Promise<Result> {
  return changing(actor.organizationId, async (tx) => {
    const row = await tx.jobClassification.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!row) return refuse("We couldn't find this classification. It may have been deleted — refresh the page.");
    const blockers = await classificationBlockers(tx, actor.organizationId, row.id);
    if (blockers.length) return refuse(`"${row.name}" can't be deleted. ${blockers.join(" ")}`);
    await tx.jobClassification.delete({ where: { id: row.id } });
    await audit(tx, actor, { action: "DELETE", entityType: "JobClassification", entityId: row.id, description: `Deleted the classification "${row.name}".`, before: row });
    return { ok: true, message: `"${row.name}" deleted.` };
  });
}

export async function classifyPositions(actor: Actor, input: { positionIds: string[]; classificationId?: string | null; locationId?: string | null }): Promise<Result> {
  if (!input.positionIds.length) return refuse("Choose at least one position.");
  return changing(actor.organizationId, async (tx) => {
    const positions = await tx.position.findMany({ where: { id: { in: input.positionIds }, department: { organizationId: actor.organizationId } }, select: { id: true, title: true, jobClassificationId: true, locationId: true } });
    if (positions.length !== new Set(input.positionIds).size) return refuse("We couldn't find one of the positions you chose. It may have been removed — refresh the page and choose again.");
    if (input.classificationId && !(await tx.jobClassification.findFirst({ where: { id: input.classificationId, organizationId: actor.organizationId } }))) return refuse("We couldn't find this classification. It may have been deleted — refresh the page.");
    if (input.locationId && !(await tx.location.findFirst({ where: { id: input.locationId, organizationId: actor.organizationId } }))) return refuse("We couldn't find this location. It may have been deleted — refresh the page.");
    const data = { ...(input.classificationId !== undefined ? { jobClassificationId: input.classificationId } : {}), ...(input.locationId !== undefined ? { locationId: input.locationId } : {}) };
    for (const p of positions) {
      await tx.position.update({ where: { id: p.id }, data });
      await audit(tx, actor, { action: "UPDATE", entityType: "Position", entityId: p.id, description: `Changed the classification or location of ${p.title}.`, before: p, after: data });
    }
    return { ok: true, message: "Saved." };
  });
}

/** An extra seat beside someone's current one. Their main assignment is untouched. */
export async function addSecondarySeat(actor: Actor, input: { employeeId: string; positionId: string; startsOn: Date; endsOn?: Date | null }): Promise<Result> {
  if (Number.isNaN(input.startsOn.getTime()) || (input.endsOn && input.endsOn < input.startsOn)) return refuse("Check the dates.");
  return changing(actor.organizationId, async (tx) => {
    const employee = await tx.employee.findFirst({ where: { id: input.employeeId, organizationId: actor.organizationId, deletedAt: null }, include: { assignments: { where: { OR: [{ isCurrent: true }, { isSecondary: true }] } } } });
    const position = await tx.position.findFirst({ where: { id: input.positionId, isActive: true, department: { organizationId: actor.organizationId } } });
    if (!employee || !position) return refuse("Choose an employee and a position in use.");
    const today = dayFrom(dayNumber(new Date()));
    if (employee.positionId === position.id || employee.assignments.some((a) => a.positionId === position.id && (a.isCurrent || !a.endDate || a.endDate >= today))) return refuse(`${employee.firstName} already holds this position.`);
    const row = await tx.employeeAssignment.create({ data: { employeeId: employee.id, positionId: position.id, departmentId: position.departmentId, startDate: input.startsOn, endDate: input.endsOn ?? null, isCurrent: false, isSecondary: true } });
    await audit(tx, actor, { action: "CREATE", entityType: "SecondaryAssignment", entityId: row.id, description: `${employee.firstName} ${employee.lastName} also holds ${position.title}${position.code ? ` (${position.code})` : ""}.`, after: row });
    return { ok: true, message: "Extra position added. Their main position did not change." };
  });
}

export async function endSecondarySeat(actor: Actor, input: { employeeId: string; positionId: string }): Promise<Result> {
  return changing(actor.organizationId, async (tx) => {
    const today = dayFrom(dayNumber(new Date()));
    const rows = await tx.employeeAssignment.findMany({ where: { employeeId: input.employeeId, positionId: input.positionId, isSecondary: true, employee: { organizationId: actor.organizationId }, OR: [{ endDate: null }, { endDate: { gte: today } }] } });
    if (!rows.length) return refuse("That extra position has already ended.");
    for (const r of rows) {
      const last = dayFrom(dayNumber(today) - 1);
      await tx.employeeAssignment.update({ where: { id: r.id }, data: { endDate: last < r.startDate ? r.startDate : last } });
      await audit(tx, actor, { action: "END", entityType: "SecondaryAssignment", entityId: r.id, description: "Ended an extra position.", before: { endDate: r.endDate }, after: { endDate: last } });
    }
    return { ok: true, message: "Extra position ended." };
  });
}

/**
 * Remove an extra position added in error, as if it was never added. Refused
 * when it came from an approved position change, or when the person has
 * already decided or signed leave in it; ending it is the way then.
 */
export async function removeSecondarySeat(actor: Actor, input: { employeeId: string; positionId: string; reason: string }): Promise<Result> {
  const reason = input.reason.trim().slice(0, 500);
  if (reason.length < 3) return refuse("Say briefly why it was added in error.");
  return changing(actor.organizationId, async (tx) => {
    const today = dayFrom(dayNumber(new Date()));
    const rows = await tx.employeeAssignment.findMany({
      where: { employeeId: input.employeeId, positionId: input.positionId, isSecondary: true, employee: { organizationId: actor.organizationId }, OR: [{ endDate: null }, { endDate: { gte: today } }] },
      include: { employee: { select: { firstName: true, lastName: true, user: { select: { id: true } } } }, position: { select: { title: true, code: true } } },
    });
    if (!rows.length) return refuse("That extra position has already ended or been removed.");
    const ids = rows.map((r) => r.id);
    const earliest = rows.reduce((min, r) => (r.startDate < min ? r.startDate : min), rows[0]!.startDate);
    const userId = rows[0]!.employee.user?.id ?? null;
    const [applied, appraisals, decisions, acknowledgements] = await Promise.all([
      tx.employeeJobChange.count({ where: { appliedAssignmentId: { in: ids }, status: "APPLIED" } }),
      tx.performanceAppraisal.count({ where: { assignmentId: { in: ids } } }),
      userId ? tx.leaveApprovalStep.count({ where: { approverPositionId: input.positionId, approverUserId: userId, decidedAt: { gte: earliest }, status: { in: ["APPROVED", "REJECTED"] } } }) : Promise.resolve(0),
      tx.leaveRequestAcknowledgement.count({ where: { positionId: input.positionId, acknowledgerEmployeeId: input.employeeId, acknowledgedAt: { gte: earliest } } }),
    ]);
    const blockers: string[] = [];
    if (applied) blockers.push("It came from an approved position change, so it stays on file.");
    if (appraisals) blockers.push(`${plural(appraisals, "appraisal is", "appraisals are")} linked to it.`);
    if (decisions + acknowledgements) blockers.push(`They have already decided or signed ${plural(decisions + acknowledgements, "leave request", "leave requests")} in it.`);
    if (blockers.length) return refuse(`It can't be removed. ${blockers.join(" ")} End it instead.`);
    await tx.employeeAssignment.deleteMany({ where: { id: { in: ids } } });
    const who = `${rows[0]!.employee.firstName} ${rows[0]!.employee.lastName}`;
    const seat = `${rows[0]!.position?.title ?? "a position"}${rows[0]!.position?.code ? ` (${rows[0]!.position.code})` : ""}`;
    for (const r of rows) {
      await audit(tx, actor, { action: "DELETE", entityType: "SecondaryAssignment", entityId: r.id, description: `Removed ${seat} as an extra position of ${who}, added in error: ${reason}`, before: { employeeId: r.employeeId, positionId: r.positionId, departmentId: r.departmentId, startDate: r.startDate, endDate: r.endDate }, after: { reason } });
    }
    return { ok: true, message: "Extra position removed." };
  });
}

/** Kept here so pages need no direct database access. */
export async function secondarySeats(organizationId: string) {
  return prisma.employeeAssignment.findMany({ where: { isSecondary: true, employee: { organizationId } }, select: { employeeId: true, positionId: true, startDate: true, endDate: true }, orderBy: { startDate: "desc" } });
}
