/**
 * Authority Coverage Engine: what goes unsigned while an officer is away.
 * Pure. It runs the real stage resolver for each day of the absence.
 */
import { authoritiesOf, isAway, resolveStage, type Capacity } from "./authority";
import { dayFrom, dayNumber, isHumanAction, type Coverage, type OrgSnapshot, type RequestContext, type Stage } from "./model";

export type Duty = {
  requestType: string;
  stageName: string;
  action: string;
  employeeIds: string[];
};
export type CoveragePeriod = { from: string; to: string; by: { userId: string | null; name: string; capacity: Capacity }[]; held: number };
export type CoverageAssessment = {
  hasDuties: boolean;
  authorities: { reference: string; name: string }[];
  duties: Duty[];
  affectedEmployees: number;
  periods: CoveragePeriod[];
  /** Days when someone was arranged (temporary authority, alternate, backup) for everything. */
  arranged: boolean;
  /** Days nobody at all could sign. */
  uncoveredDays: number;
  /** Days that would only be signed by moving up the line. */
  escalatedDays: number;
  conflicts: string[];
};

export type RoutedStages = { employeeId: string; requestType: string; stages: Stage[] }[];
const ARRANGED: ReadonlySet<Capacity> = new Set(["ACTING", "TEMPORARY", "ALTERNATE", "GROUP", "POOL", "PRIMARY"]);
const iso = (n: number) => dayFrom(n).toISOString().slice(0, 10);

/** Days on which anything could change, so whole stretches are judged once. */
function breakpoints(org: OrgSnapshot, coverages: Coverage[], from: number, to: number): number[] {
  const points = new Set([from]);
  const add = (start: Date | null, end: Date | null) => {
    if (start && dayNumber(start) > from && dayNumber(start) <= to) points.add(dayNumber(start));
    if (end && dayNumber(end) + 1 > from && dayNumber(end) + 1 <= to) points.add(dayNumber(end) + 1);
  };
  for (const c of coverages) if (!c.revokedAt) add(c.startsOn, c.endsOn);
  for (const a of org.absences) add(a.from, a.to);
  for (const a of org.acting) add(a.from, a.to);
  for (const r of org.rules) if (!r.endedAt) add(r.effectiveFrom, r.effectiveTo);
  for (const a of org.authorities) if (!a.revokedAt) add(a.effectiveFrom, a.effectiveTo);
  return [...points].sort((a, b) => a - b);
}

export function assessCoverage(org: OrgSnapshot, input: { userId: string; from: Date; to: Date; routes: RoutedStages }): CoverageAssessment {
  const employeeId = org.users.get(input.userId)?.employeeId ?? null;
  const first = dayNumber(input.from);
  const last = Math.max(first, dayNumber(input.to));
  const present: OrgSnapshot = { ...org, absences: org.absences.filter((a) => a.employeeId !== employeeId) };
  const away: OrgSnapshot = { ...present, absences: [...present.absences, ...(employeeId ? [{ employeeId, from: input.from, to: input.to, requestId: null }] : [])] };
  const request = (e: string, type: string, day: number): RequestContext => ({ requestType: type, subjectEmployeeId: e, days: 1, amount: 0, facts: {}, asOf: dayFrom(day) });

  // What they would be asked to sign if they were at work.
  const duties = new Map<string, Duty & { stage: Stage }>();
  for (const route of input.routes) {
    if (route.employeeId === employeeId) continue;
    for (const stage of route.stages) {
      if (!isHumanAction(stage.action)) continue;
      const usual = resolveStage(present, stage, request(route.employeeId, route.requestType, first));
      // Judge by the usual officer, so a colleague's own absence does not add duties.
      if (usual.status !== "RESOLVED" || !usual.officers.some((o) => o.userId === input.userId && (o.capacity === "PRIMARY" || o.capacity === "GROUP" || o.capacity === "ACTING"))) continue;
      const key = `${route.requestType}|${stage.key}|${stage.name}|${JSON.stringify(stage.selector)}`;
      const duty = duties.get(key) ?? { requestType: route.requestType, stageName: stage.name, action: stage.action, employeeIds: [], stage };
      duty.employeeIds.push(route.employeeId);
      duties.set(key, duty);
    }
  }

  const conflicts = new Set<string>();
  for (const c of org.coverages) {
    if (c.revokedAt || c.kind !== "DELEGATION" || c.fromUserId !== input.userId) continue;
    if (dayNumber(c.startsOn) > last || (c.endsOn && dayNumber(c.endsOn) < first)) continue;
    const name = org.users.get(c.toUserId)?.name ?? "The substitute";
    const substitute = org.users.get(c.toUserId)?.employeeId ?? null;
    for (let d = Math.max(first, dayNumber(c.startsOn)); d <= Math.min(last, c.endsOn ? dayNumber(c.endsOn) : last); d += 1) {
      if (isAway(org, substitute, dayFrom(d))) { conflicts.add(`${name} is also away during part of this period.`); break; }
    }
  }

  const periods: CoveragePeriod[] = [];
  let uncoveredDays = 0;
  let escalatedDays = 0;
  if (duties.size) {
    const points = breakpoints(org, org.coverages, first, last);
    points.forEach((start, i) => {
      const end = (points[i + 1] ?? last + 1) - 1;
      const by = new Map<string, CoveragePeriod["by"][number]>();
      let held = 0;
      for (const duty of duties.values()) {
        for (const e of duty.employeeIds) {
          const r = resolveStage(away, duty.stage, request(e, duty.requestType, start));
          if (r.status !== "RESOLVED") held += 1;
          else for (const o of r.officers) by.set(`${o.userId}|${o.capacity}`, { userId: o.userId, name: o.name, capacity: o.capacity });
        }
      }
      const days = end - start + 1;
      if (held) uncoveredDays += days;
      if ([...by.values()].some((b) => !ARRANGED.has(b.capacity))) escalatedDays += days;
      periods.push({ from: iso(start), to: iso(end), by: [...by.values()], held });
    });
  }
  const list = [...duties.values()].map(({ requestType, stageName, action, employeeIds }) => ({ requestType, stageName, action, employeeIds }));
  const authorities = authoritiesOf(org, input.userId, input.from).filter((a) => !a.revokedAt && (!a.effectiveTo || a.effectiveTo >= input.from));
  return {
    hasDuties: list.length > 0 || authorities.length > 0,
    authorities: authorities.map((a) => ({ reference: a.reference, name: a.name })),
    duties: list,
    affectedEmployees: new Set(list.flatMap((d) => d.employeeIds)).size,
    periods,
    arranged: uncoveredDays === 0 && escalatedDays === 0,
    uncoveredDays,
    escalatedDays,
    conflicts: [...conflicts],
  };
}
