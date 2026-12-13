/** Classifications, staffing minimums and extra seats. Departments and positions keep their own services. */
import { prisma } from "@/lib/prisma";
import { dayFrom, dayNumber } from "@/src/modules/governance/lib/model";
import { audit, changing, refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";

export async function saveClassification(actor: Actor, input: { id?: string | null; code: string; name: string; grade?: string | null; managementLevel?: number | null }): Promise<Result> {
  const code = input.code.trim().toUpperCase().slice(0, 30), name = input.name.trim().slice(0, 120);
  if (!code || !name) return refuse("Give the classification a code and a name.");
  if (input.managementLevel != null && (!Number.isInteger(input.managementLevel) || input.managementLevel < 1 || input.managementLevel > 20)) return refuse("The management level is a number from 1 (top) to 20.");
  return changing(actor.organizationId, async (tx) => {
    const before = input.id ? await tx.jobClassification.findFirst({ where: { id: input.id, organizationId: actor.organizationId } }) : null;
    if (input.id && !before) return refuse("That classification was not found.");
    if (await tx.jobClassification.findFirst({ where: { organizationId: actor.organizationId, code, ...(input.id ? { id: { not: input.id } } : {}) } })) return refuse("Another classification has this code.");
    const data = { code, name, grade: input.grade?.trim() || null, managementLevel: input.managementLevel ?? null };
    const row = before ? await tx.jobClassification.update({ where: { id: before.id }, data }) : await tx.jobClassification.create({ data: { ...data, organizationId: actor.organizationId } });
    await audit(tx, actor, { action: before ? "UPDATE" : "CREATE", entityType: "JobClassification", entityId: row.id, description: `${before ? "Changed" : "Added"} the classification "${name}".`, before, after: row });
    return { ok: true, message: "Saved." };
  });
}

export async function classifyPositions(actor: Actor, input: { positionIds: string[]; classificationId?: string | null; locationId?: string | null }): Promise<Result> {
  if (!input.positionIds.length) return refuse("Choose at least one position.");
  return changing(actor.organizationId, async (tx) => {
    const positions = await tx.position.findMany({ where: { id: { in: input.positionIds }, department: { organizationId: actor.organizationId } }, select: { id: true, title: true, jobClassificationId: true, locationId: true } });
    if (positions.length !== new Set(input.positionIds).size) return refuse("One of those positions was not found.");
    if (input.classificationId && !(await tx.jobClassification.findFirst({ where: { id: input.classificationId, organizationId: actor.organizationId } }))) return refuse("That classification was not found.");
    if (input.locationId && !(await tx.location.findFirst({ where: { id: input.locationId, organizationId: actor.organizationId } }))) return refuse("That location was not found.");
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

/** Kept here so pages need no direct database access. */
export async function secondarySeats(organizationId: string) {
  return prisma.employeeAssignment.findMany({ where: { isSecondary: true, employee: { organizationId } }, select: { employeeId: true, positionId: true, startDate: true, endDate: true }, orderBy: { startDate: "desc" } });
}
