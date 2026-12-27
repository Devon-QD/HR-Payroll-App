import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { userNames } from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import { cannotDecide, kindLabel, parseImpact, statusLabel, type ImpactRow, type Placement } from "@/src/modules/hr/lib/job-change";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { assessSeatChange, type ProposedSeat } from "@/src/modules/hr/services/job-change-impact";
import { jobChangeHref, otherDeciders } from "@/src/modules/hr/services/job-changes";

const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
type Viewer = { userId: string; employeeId: string | null; can: (permission: string) => boolean };

/** A link is shown only to someone who may open the page. */
const NEEDS: [string, string[]][] = [
  ["/administration/access", ["identity.user.view"]],
  ["/governance", ["governance.view", "governance.manage", "governance.authority.manage", "governance.workflow.publish"]],
  ["/appraisals", ["people.manage"]],
];
export const openLinks = (rows: ImpactRow[], can: Viewer["can"]): ImpactRow[] =>
  rows.map((row) => {
    const needs = NEEDS.find(([path]) => row.href?.startsWith(path))?.[1];
    return needs && !needs.some(can) ? { ...row, href: null, link: null } : row;
  });

async function seatTitles(rows: { fromPositionId: string | null; toPositionId: string | null; reportsToPositionId: string | null; fromDepartmentId: string | null; toDepartmentId: string }[]) {
  const [positions, departments] = await Promise.all([
    prisma.position.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.fromPositionId, r.toPositionId, r.reportsToPositionId]))].filter((id): id is string => Boolean(id)) } }, select: { id: true, title: true } }),
    prisma.department.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.fromDepartmentId, r.toDepartmentId]))].filter((id): id is string => Boolean(id)) } }, select: { id: true, name: true } }),
  ]);
  const title = new Map(positions.map((p) => [p.id, p.title])), name = new Map(departments.map((d) => [d.id, d.name]));
  const place = (positionId: string | null, departmentId: string | null) => {
    const p = positionId ? (title.get(positionId) ?? "a position since removed") : "No position", d = departmentId ? name.get(departmentId) : null;
    return d ? `${p}, ${d}` : p;
  };
  return { title, place };
}

export type JobChangeLine = { id: string; href: string; kind: string; placement: Placement; from: string; to: string | null; place: string; status: string; open: boolean; problem: string | null };



/** Planned, in effect and past changes of one person, newest first. */
export async function listJobChanges(organizationId: string, employeeId: string): Promise<JobChangeLine[]> {
  const rows = await prisma.employeeJobChange.findMany({ where: { organizationId, employeeId }, orderBy: [{ effectiveFrom: "desc" }, { proposedAt: "desc" }] });
  if (!rows.length) return [];
  const { place } = await seatTitles(rows);
  const today = todayIsoDate();
  return rows.map((r) => ({
    id: r.id, href: jobChangeHref(employeeId, r.id), kind: kindLabel(r.kind), placement: r.placement as Placement, from: iso(r.effectiveFrom)!, to: iso(r.effectiveTo), place: place(r.toPositionId, r.toDepartmentId),
    status: statusLabel({ ...r, effectiveFrom: iso(r.effectiveFrom)!, effectiveTo: iso(r.effectiveTo) }, today), open: ["PROPOSED", "APPROVED"].includes(r.status) || (r.placement === "BESIDE" && r.status === "APPLIED" && iso(r.effectiveTo)! >= today), problem: r.problem,
  }));
}

export type WaitingJobChange = { id: string; employeeId: string; name: string; number: string; kind: string; place: string; from: string; status: "PROPOSED" | "STOPPED"; at: Date; mine: boolean };

/** For To do: proposals someone else made that this person may decide, and approved ones that could not take effect. */
export async function listWaitingJobChanges(organizationId: string, viewer: { userId: string; employeeId: string | null }): Promise<WaitingJobChange[]> {
  const rows = await prisma.employeeJobChange.findMany({
    where: { organizationId, employeeId: { not: viewer.employeeId ?? "-" }, employee: staffOnlyEmployeeWhere(), OR: [{ status: "PROPOSED" }, { status: "APPROVED", problem: { not: null } }] },
    orderBy: { proposedAt: "asc" }, take: 200,
    include: { employee: { select: { firstName: true, lastName: true, preferredName: true, employeeNumber: true } } },
  });
  if (!rows.length) return [];
  const { place } = await seatTitles(rows);
  return Promise.all(rows.map(async (r) => ({
    id: r.id, employeeId: r.employeeId, name: `${r.employee.preferredName?.trim() || r.employee.firstName} ${r.employee.lastName}`, number: r.employee.employeeNumber, kind: kindLabel(r.kind), place: place(r.toPositionId, r.toDepartmentId), from: iso(r.effectiveFrom)!,
    status: r.status === "PROPOSED" ? ("PROPOSED" as const) : ("STOPPED" as const), at: r.proposedAt,
    mine: r.status === "PROPOSED" && r.proposedByUserId === viewer.userId && (await otherDeciders(organizationId, r.proposedByUserId, r.employeeId)).length > 0,
  })));
}

export type JobChangeView = {
  id: string; employeeId: string; name: string; number: string; kind: string; placement: Placement; from: string; to: string | null;
  was: string; place: string; line: string | null; referenceNumber: string | null; reason: string; notes: string | null;
  status: string; statusText: string; problem: string | null; decisionNote: string | null; cancelReason: string | null; seen: string;
  did: DidStep[]; waiting: string[]; cannotDecide: string | null; alone: boolean; canCancel: boolean; canEnd: boolean;
  impact: ImpactRow[]; /** True: what the person who approved it was shown. */ impactThen: boolean;
};

export async function getJobChange(organizationId: string, employeeId: string, id: string, viewer: Viewer): Promise<JobChangeView | null> {
  const r = await prisma.employeeJobChange.findFirst({ where: { id, employeeId, organizationId, employee: staffOnlyEmployeeWhere() }, include: { employee: { select: { firstName: true, lastName: true, preferredName: true, employeeNumber: true } } } });
  if (!r) return null;
  const [{ title, place }, names, others] = await Promise.all([seatTitles([r]), userNames([r.proposedByUserId, r.decidedByUserId, r.cancelledByUserId]), otherDeciders(organizationId, r.proposedByUserId, employeeId)]);
  const today = todayIsoDate();
  const own = viewer.employeeId === employeeId;
  const [from, to] = [iso(r.effectiveFrom)!, iso(r.effectiveTo)];
  const open = r.status === "PROPOSED";
  const impact = open ? await assessSeatChange(organizationId, employeeId, { placement: r.placement as Placement, departmentId: r.toDepartmentId, positionId: r.toPositionId, reportsToPositionId: r.reportsToPositionId, from, to, actingId: r.kind === "ACTING_APPOINTMENT" ? r.id : null }) : parseImpact(r.impact);
  return {
    id, employeeId, name: `${r.employee.preferredName?.trim() || r.employee.firstName} ${r.employee.lastName}`, number: r.employee.employeeNumber, kind: kindLabel(r.kind), placement: r.placement as Placement, from, to,
    was: place(r.fromPositionId, r.fromDepartmentId), place: place(r.toPositionId, r.toDepartmentId), line: r.reportsToPositionId ? (title.get(r.reportsToPositionId) ?? null) : null,
    referenceNumber: r.referenceNumber, reason: r.reason, notes: r.notes, status: r.status, statusText: statusLabel({ ...r, effectiveFrom: from, effectiveTo: to }, today), problem: r.problem, decisionNote: r.decisionNote, cancelReason: r.cancelReason, seen: r.updatedAt.toISOString(),
    did: didSteps(names, [{ action: "Proposed", userId: r.proposedByUserId, at: r.proposedAt }, { action: r.status === "DECLINED" ? "Declined" : "Approved", userId: r.decidedByUserId, at: r.decidedAt }, { action: "Cancelled", userId: r.cancelledByUserId, at: r.cancelledAt }]),
    waiting: open ? ["Not approved yet"] : [],
    cannotDecide: open ? cannotDecide(viewer, r, others.length > 0) : null, alone: open && others.length === 0 && viewer.userId === r.proposedByUserId,
    canCancel: !own && ["PROPOSED", "APPROVED"].includes(r.status), canEnd: !own && r.placement === "BESIDE" && r.status === "APPLIED" && to! >= today,
    impact: openLinks(impact, viewer.can), impactThen: !open,
  };
}

export type JobChangeFormData = {
  employee: { id: string; name: string; number: string; position: string; since: string | null; line: string | null };
  departments: { id: string; name: string; positions: { id: string; title: string }[] }[];
  planned: JobChangeLine[];
};

export async function getJobChangeForm(organizationId: string, employeeId: string): Promise<JobChangeFormData | null> {
  const [employee, departments, planned] = await Promise.all([
    prisma.employee.findFirst({ where: { id: employeeId, organizationId, AND: staffOnlyEmployeeWhere() }, select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true, positionId: true, position: { select: { title: true } }, department: { select: { name: true } }, assignments: { where: { isCurrent: true }, take: 1, select: { startDate: true, reportsToPosition: { select: { title: true } } } } } }),
    prisma.department.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, positions: { where: { isActive: true }, orderBy: { title: "asc" }, select: { id: true, title: true, code: true } } } }),
    listJobChanges(organizationId, employeeId),
  ]);
  if (!employee) return null;
  const twice = new Set(departments.flatMap((d) => d.positions.map((p) => p.title).filter((t, i, all) => all.indexOf(t) !== i)));
  return {
    employee: { id: employee.id, name: `${employee.preferredName?.trim() || employee.firstName} ${employee.lastName}`, number: employee.employeeNumber, position: [employee.position?.title ?? "No position", employee.department?.name].filter(Boolean).join(", "), since: iso(employee.assignments[0]?.startDate ?? null), line: employee.assignments[0]?.reportsToPosition?.title ?? null },
    departments: departments.map((d) => ({ id: d.id, name: d.name, positions: d.positions.map((p) => ({ id: p.id, title: twice.has(p.title) && p.code ? `${p.title} (${p.code})` : p.title })) })),
    planned: planned.filter((c) => c.open),
  };
}

/** The same check for a contract that comes with another position. Null when it does not. */
export async function getContractSeatImpact(organizationId: string, contract: { id: string; employeeId: string }, can: Viewer["can"]): Promise<{ place: string; rows: ImpactRow[] } | null> {
  const row = await prisma.employmentContract.findFirst({
    where: { id: contract.id, employeeId: contract.employeeId, employee: { organizationId, AND: staffOnlyEmployeeWhere() }, isCurrent: false, status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "AWAITING_SIGNATURE"] } },
    select: { startDate: true, positionId: true, position: { select: { departmentId: true, title: true, department: { select: { name: true } } } }, employee: { select: { positionId: true, assignments: { where: { isCurrent: true }, take: 1, select: { reportsToPositionId: true } } } } },
  });
  if (!row?.position || !row.employee.positionId || row.positionId === row.employee.positionId) return null;
  // Starting a contract carries their own line over, unless it is the new position itself.
  const line = row.employee.assignments[0]?.reportsToPositionId ?? null;
  const seat: ProposedSeat = { placement: "MOVE", departmentId: row.position.departmentId, positionId: row.positionId, reportsToPositionId: line === row.positionId ? null : line, from: iso(row.startDate)!, to: null };
  return { place: `${row.position.title}, ${row.position.department.name}`, rows: openLinks(await assessSeatChange(organizationId, contract.employeeId, seat), can) };
}

/** Everyone's open changes, for the People lifecycle page. */
export async function listOpenJobChanges(organizationId: string) {
  const rows = await prisma.employeeJobChange.findMany({
    where: { organizationId, status: { in: ["PROPOSED", "APPROVED", "APPLIED"] }, employee: staffOnlyEmployeeWhere(), OR: [{ status: { in: ["PROPOSED", "APPROVED"] } }, { placement: "BESIDE", effectiveTo: { gte: new Date(`${todayIsoDate()}T00:00:00.000Z`) } }] },
    orderBy: [{ effectiveFrom: "asc" }], take: 200, include: { employee: { select: { firstName: true, lastName: true, preferredName: true } } },
  });
  if (!rows.length) return [];
  const { place } = await seatTitles(rows);
  return rows.map((r) => ({ id: r.id, employeeId: r.employeeId, href: jobChangeHref(r.employeeId, r.id), name: `${r.employee.preferredName?.trim() || r.employee.firstName} ${r.employee.lastName}`, kind: kindLabel(r.kind), place: place(r.toPositionId, r.toDepartmentId), from: iso(r.effectiveFrom)!, to: iso(r.effectiveTo), status: statusLabel({ ...r, effectiveFrom: iso(r.effectiveFrom)!, effectiveTo: iso(r.effectiveTo) }, todayIsoDate()) }));
}

/** Whether an acting appointment also has its position, and where to see or plan that. */
export async function getActingSeat(organizationId: string, employeeId: string, acting: { positionId: string; from: string | null; to: string | null }): Promise<{ held: boolean; href: string }> {
  const planned = (await prisma.employeeJobChange.findMany({ where: { organizationId, employeeId, placement: "BESIDE", toPositionId: acting.positionId, status: { in: ["PROPOSED", "APPROVED", "APPLIED"] } }, orderBy: { proposedAt: "desc" } }))
    .find((c) => (!acting.to || iso(c.effectiveFrom)! <= acting.to) && (!acting.from || iso(c.effectiveTo)! >= acting.from));
  if (planned) return { held: true, href: jobChangeHref(employeeId, planned.id) };
  const query = new URLSearchParams({ kind: "ACTING_APPOINTMENT", position: acting.positionId, ...(acting.from ? { from: acting.from } : {}), ...(acting.to ? { to: acting.to } : {}) });
  return { held: false, href: `/people/employees/${employeeId}/assignments/new?${query}` };
}
