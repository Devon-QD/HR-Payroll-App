/** Staffing and signing cover around a leave request. */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { checkOfficer, seatsOf } from "@/src/modules/governance/lib/authority";
import { assessCoverage, type CoverageAssessment, type RoutedStages } from "@/src/modules/governance/lib/coverage";
import { dayFrom, dayNumber, type OrgSnapshot } from "@/src/modules/governance/lib/model";
import { resolveRelationship } from "@/src/modules/governance/lib/rules";
import { endCoverIn } from "@/src/modules/governance/services/authority-setup";
import { enqueue } from "@/src/modules/governance/services/outbox";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";
import { changing, type Tx } from "@/src/modules/governance/services/shared";
import { chooseWorkflow, loadPublished, type PublishedTemplates } from "@/src/modules/governance/services/templates";

type Db = Tx | typeof prisma;
const PENDING = ["SUBMITTED", "AWAITING_ACKNOWLEDGEMENT", "PENDING_APPROVAL", "MANAGER_APPROVED"] as const;
const FINAL = ["APPROVED", "RECEIVED"] as const;
export const LEAVE_TYPES = ["leave.vacation", "leave.sick", "leave.personal", "leave.other"] as const;

export type Staffing = { headcount: number; minimum: number | null; mostAway: number; worstDay: string | null; belowMinimum: boolean };

/** Busiest day in the period, counting this person as away. */
export async function staffingFor(db: Db, input: { departmentId: string | null; employeeId: string; from: Date; to: Date }): Promise<Staffing> {
  if (!input.departmentId) return { headcount: 0, minimum: null, mostAway: 0, worstDay: null, belowMinimum: false };
  const [department, headcount, leave] = await Promise.all([
    db.department.findUnique({ where: { id: input.departmentId }, select: { minimumOnDuty: true } }),
    // Staff only: Board members do not count towards cover.
    db.employee.count({ where: { departmentId: input.departmentId, deletedAt: null, isArchived: false, employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] }, workforceCategory: { not: "BOARD" } } }),
    db.leaveRequest.findMany({ where: { employeeId: { not: input.employeeId }, employee: { departmentId: input.departmentId }, status: { in: [...FINAL] }, startDate: { lte: input.to }, endDate: { gte: input.from } }, select: { employeeId: true, startDate: true, endDate: true } }),
  ]);
  let mostAway = 0, worst: number | null = null;
  const last = Math.min(dayNumber(input.to), dayNumber(input.from) + 366);
  for (let d = dayNumber(input.from); d <= last; d += 1) {
    const away = 1 + new Set(leave.filter((l) => dayNumber(l.startDate) <= d && dayNumber(l.endDate) >= d).map((l) => l.employeeId)).size;
    if (away > mostAway) { mostAway = away; worst = d; }
  }
  const minimum = department?.minimumOnDuty ?? null;
  return { headcount, minimum, mostAway, worstDay: worst == null ? null : dayFrom(worst).toISOString().slice(0, 10), belowMinimum: minimum != null && headcount - mostAway < minimum };
}

export function staffingWarnings(s: Staffing, maxAway: number | null): string[] {
  const day = s.worstDay ? formatDisplayDate(new Date(`${s.worstDay}T00:00:00.000Z`)) : "";
  return [
    ...(s.belowMinimum ? [`Only ${s.headcount - s.mostAway} of ${s.headcount} would be at work on ${day}. The department needs ${s.minimum}.`] : []),
    ...(maxAway != null && s.mostAway > maxAway ? [`${s.mostAway} people would be away on ${day}. The limit is ${maxAway}.`] : []),
  ];
}

function routesFor(org: OrgSnapshot, published: PublishedTemplates, at: Date): RoutedStages {
  return [...org.employees.values()].filter((e) => !e.isBoard && ["ACTIVE", "ON_LEAVE"].includes(e.status)).flatMap((e) =>
    LEAVE_TYPES.flatMap((requestType) => {
      const chosen = chooseWorkflow(org, published, e.id, requestType, at);
      return chosen.status === "FOUND" ? [{ employeeId: e.id, requestType, stages: chosen.graph.stages }] : [];
    }));
}

export function assessOfficer(org: OrgSnapshot, published: PublishedTemplates, userId: string, from: Date, to: Date): CoverageAssessment {
  return assessCoverage(org, { userId, from, to, routes: routesFor(org, published, from) });
}

/** A suggestion only. Nobody is given authority by it. */
export function suggestSubstitute(org: OrgSnapshot, officerUserId: string, from: Date, to: Date): { userId: string; name: string; why: string } | null {
  const seat = org.positions.get(seatsOf(org, officerUserId)[0] ?? "");
  const usable = (id: string) => {
    const employeeId = org.users.get(id)?.employeeId ?? "";
    return id !== officerUserId && checkOfficer(org, id, { requestType: "leave", subjectEmployeeId: "", days: null, amount: null, facts: {}, asOf: from }).ok && !org.absences.some((a) => a.employeeId === employeeId && a.from <= to && a.to >= from);
  };
  const options: { id: string; why: string }[] = org.coverages.filter((c) => c.kind === "ALTERNATE" && c.fromUserId === officerUserId && !c.revokedAt).map((c) => ({ id: c.toUserId, why: "Already the standing alternate." }));
  if (seat) {
    const peers = [...org.positions.values()].filter((p) => p.id !== seat.id && !p.isGovernance && p.isActive && (seat.managementLevel != null ? p.managementLevel === seat.managementLevel : p.reportsToPositionId != null && p.reportsToPositionId === seat.reportsToPositionId && [...org.positions.values()].some((q) => q.reportsToPositionId === p.id)));
    for (const p of peers.sort((a, b) => Number(b.departmentId === seat.departmentId) - Number(a.departmentId === seat.departmentId) || a.title.localeCompare(b.title))) {
      for (const h of p.holderIds) { const id = org.employees.get(h)?.userId; if (id) options.push({ id, why: "A manager at the same level, at work for the whole period." }); }
    }
  }
  const pick = options.find((o) => usable(o.id));
  return pick ? { userId: pick.id, name: org.users.get(pick.id)!.name, why: pick.why } : null;
}

/** Who should arrange cover: the officer directly above, if there is one. */
function arranger(org: OrgSnapshot, officerUserId: string, at: Date): string | null {
  const found = resolveRelationship(org, { employeeId: org.users.get(officerUserId)?.employeeId ?? null, contextCode: "administrative", at });
  if (found.status !== "FOUND") return null;
  return found.userId ?? org.positions.get(found.positionId ?? "")?.holderIds.map((h) => org.employees.get(h)?.userId).find((id) => id) ?? null;
}

const dates = (from: Date, to: Date) => `${formatDisplayDate(from)} to ${formatDisplayDate(to)}`;

/**
 * Bring the signing cover of an officer's leave up to date. Run when leave is
 * submitted, approved, changed, cancelled or ended early, and by the
 * scheduler. Asks for cover; never grants or lengthens it.
 */
export async function syncLeaveCover(leaveRequestId: string, options: { actorUserId?: string | null; org?: OrgSnapshot; published?: PublishedTemplates } = {}): Promise<{ status: string } | null> {
  const request = await prisma.leaveRequest.findUnique({ where: { id: leaveRequestId }, include: { employee: { select: { firstName: true, lastName: true, user: { select: { id: true } } } } } });
  const officerUserId = request?.employee.user?.id;
  if (!request || !officerUserId) return null;
  const live = [...PENDING, ...FINAL].some((s) => s === request.status);
  const org = options.org ?? (await loadOrgSnapshot(request.organizationId));
  const published = options.published ?? (await loadPublished(request.organizationId));
  const returned = request.returnConfirmedAt && request.returnConfirmedAt < request.endDate ? dayFrom(dayNumber(request.returnConfirmedAt)) : null;

  return changing(request.organizationId, async (tx) => {
    const row = await tx.authorityCoverageRequirement.findUnique({ where: { leaveRequestId } });
    const actor = { userId: options.actorUserId ?? officerUserId, organizationId: request.organizationId };
    if (!live || returned) {
      const linked = await tx.workflowDelegation.findMany({ where: { leaveRequestId, revokedAt: null, kind: "DELEGATION" } });
      for (const c of linked) {
        if (!live) await endCoverIn(tx, actor, c.id, "The leave it was for did not go ahead.", null);
        else if (returned && (!c.endsOn || c.endsOn >= returned)) await endCoverIn(tx, actor, c.id, "The officer returned early.", c.startsOn < returned ? dayFrom(dayNumber(returned) - 1) : null);
      }
      if (!row || row.status === "CANCELLED") return row ? { status: row.status } : null;
      await tx.authorityCoverageRequirement.update({ where: { id: row.id }, data: { status: "CANCELLED" } });
      return { status: "CANCELLED" };
    }

    const from = request.startDate, to = request.endDate;
    const assessment = assessOfficer(org, published, officerUserId, from, to);
    if (!assessment.hasDuties) return null;
    const status = assessment.arranged ? "COVERED" : assessment.uncoveredDays > 0 ? "OPEN" : "FALLBACK";
    const datesMoved = row && (+row.startsOn !== dayNumber(from) * 86_400_000 || +row.endsOn !== dayNumber(to) * 86_400_000);
    const suggestion = suggestSubstitute(org, officerUserId, from, to);
    const asked = arranger(org, officerUserId, new Date());
    const stored = JSON.parse(JSON.stringify({ ...assessment, suggestion, duties: assessment.duties.map((d) => ({ ...d, employeeIds: undefined, people: d.employeeIds.length })) })) as Prisma.InputJsonValue;
    const data = { startsOn: from, endsOn: to, status, assessment: stored, recommendedUserId: suggestion?.userId ?? null, requestedUserIds: asked ? [asked] : [] };
    // "Let it go up the line" was for the old dates only.
    const saved = row
      ? await tx.authorityCoverageRequirement.update({ where: { id: row.id }, data: { ...data, ...(datesMoved ? { resolvedByUserId: null, resolvedAt: null, resolutionNote: null } : {}) } })
      : await tx.authorityCoverageRequirement.create({ data: { ...data, organizationId: request.organizationId, officerUserId, officerEmployeeId: request.employeeId, leaveRequestId } });

    if (status !== "COVERED" && !saved.resolvedAt) {
      const gaps = assessment.periods.filter((p) => p.held || p.by.some((b) => b.capacity === "SUPERIOR" || b.capacity === "EQUIVALENT"));
      const name = `${request.employee.firstName} ${request.employee.lastName}`;
      await enqueue(tx, request.organizationId, [{
        eventKey: `cover-needed:${saved.id}:${gaps.map((g) => `${g.from}/${g.to}`).join(",")}`, topic: "COVERAGE_REQUEST", severity: status === "OPEN" ? "WARNING" : "INFORMATION",
        title: `Arrange signing cover for ${name}`,
        message: `${name} has asked for leave from ${dates(from, to)} and signs for ${assessment.affectedEmployees} ${assessment.affectedEmployees === 1 ? "person" : "people"}. Not arranged: ${gaps.map((g) => dates(new Date(g.from), new Date(g.to))).join("; ") || dates(from, to)}.${suggestion ? ` Suggested: ${suggestion.name}.` : ""} ${status === "OPEN" ? "Without cover, requests will be held." : "Without cover, requests go to the next officer up."}`,
        actionUrl: `/governance/authority?cover=${saved.id}`, relatedType: "AuthorityCoverageRequirement", relatedId: saved.id, userIds: asked ? [asked] : [], capabilityCode: asked ? null : "governance.authority.manage", excludeUserIds: [officerUserId],
      }]);
    }
    return { status };
  });
}

/** Refusals just before the last approval, where the organisation asks for them. */
/** `dates`: judge these instead, for a change that is not applied yet. */
export async function leaveGate(tx: Tx, leaveRequestId: string, dates?: { from: Date; to: Date }): Promise<string | null> {
  const r = await tx.leaveRequest.findUniqueOrThrow({ where: { id: leaveRequestId }, include: { employee: { select: { departmentId: true, user: { select: { id: true } } } } } });
  const { from, to } = dates ?? { from: r.startDate, to: r.endDate };
  const policy = await getGovernancePolicy(r.organizationId, tx);
  if (policy.enforceStaffing) {
    const staffing = await staffingFor(tx, { departmentId: r.employee.departmentId, employeeId: r.employeeId, from, to });
    const warning = staffingWarnings(staffing, policy.maxSimultaneousAbsences)[0];
    if (warning) return warning;
  }
  if (policy.coverageBeforeFinalApproval && r.employee.user) {
    const org = await loadOrgSnapshot(r.organizationId, { db: tx });
    const a = assessOfficer(org, await loadPublished(r.organizationId, tx), r.employee.user.id, from, to);
    if (a.hasDuties && !a.arranged) {
      const row = await tx.authorityCoverageRequirement.findUnique({ where: { leaveRequestId }, select: { resolvedAt: true, startsOn: true, endsOn: true } });
      const accepted = row?.resolvedAt && a.uncoveredDays === 0 && dayNumber(row.startsOn) === dayNumber(from) && dayNumber(row.endsOn) === dayNumber(to);
      if (!accepted) return "Signing cover has to be arranged before this officer's leave can be approved.";
    }
  }
  return null;
}

/** Scheduler: every officer's upcoming or current leave. */
export async function refreshLeaveCover(now = new Date()): Promise<{ checked: number }> {
  const today = dayFrom(dayNumber(now));
  const rows = await prisma.authorityCoverageRequirement.findMany({ where: { status: { not: "CANCELLED" }, endsOn: { gte: today }, leaveRequestId: { not: null } }, select: { leaveRequestId: true, organizationId: true } });
  const cache = new Map<string, { org: OrgSnapshot; published: PublishedTemplates }>();
  for (const row of rows) {
    const loaded = cache.get(row.organizationId) ?? { org: await loadOrgSnapshot(row.organizationId), published: await loadPublished(row.organizationId) };
    cache.set(row.organizationId, loaded);
    await syncLeaveCover(row.leaveRequestId!, loaded).catch((error) => console.error("[governance] cover check failed:", error));
  }
  return { checked: rows.length };
}
