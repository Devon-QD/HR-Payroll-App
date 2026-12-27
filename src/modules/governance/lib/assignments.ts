/** One line per seat, and one per person without a seat, for the assignments table. Pure and client-safe. */
import type { Workspace } from "@/src/modules/governance/data/workspace";

export type LineDates = {
  /** The day the line in force began, where that was recorded. */
  positions: Record<string, string>; people: Record<string, string>;
  /** Lines without a date began before this day. */
  recordedFrom: string | null;
};
export type LineGaps = { /** No manager, or one that is gone or not in use. */ missing: ReadonlySet<string>; /** The manager's own position is empty. */ emptyAbove: ReadonlySet<string> };

export type AssignmentRow = {
  key: string; /** Null: this person holds no position in use. */ positionId: string | null; title: string; code: string | null; departmentId: string; department: string;
  /** Null: nobody holds it. */
  employeeId: string | null; name: string | null;
  seat: "OWN" | "EXTRA" | "ACTING" | "VACANT"; actingUntil: string | null;
  /** Who they answer to now, and the position it comes from when there is one. */
  boss: string | null; bossPositionId: string | null;
  source: "POSITION" | "PERSON" | "RULE"; since: string | null;
  planned: { id: string; title: string; on: string }[];
  problem: "NONE" | "CONFLICT" | "EMPTY" | "NO_POSITION" | null;
};

export function assignmentRows(w: Workspace, dates: LineDates, gaps: LineGaps): AssignmentRow[] {
  const seats = new Map(w.positions.map((p) => [p.id, p])), people = new Map(w.people.map((p) => [p.id, p])), departments = new Map(w.departments.map((d) => [d.id, d.name]));
  const bossName = (id: string | null) => {
    const p = seats.get(id ?? "");
    if (!p) return null;
    const holder = p.holderIds.map((h) => people.get(h)?.name).find(Boolean);
    return holder ? `${holder}, ${p.title}` : `${p.title}${p.isGovernance ? "" : " (vacant)"}`;
  };
  const rows: AssignmentRow[] = [];
  for (const p of w.positions) {
    if (!p.isActive || p.isGovernance) continue;
    const base = { positionId: p.id, title: p.title, code: p.code, departmentId: p.departmentId, department: departments.get(p.departmentId) ?? "", planned: w.planned.filter((x) => x.positionIds.includes(p.id)).map((x) => ({ id: x.id, title: x.title, on: x.on })) };
    const line = { boss: bossName(p.reportsToPositionId), bossPositionId: p.reportsToPositionId, source: "POSITION" as const, since: dates.positions[p.id] ?? null };
    const problem = gaps.missing.has(p.id) ? ("NONE" as const) : gaps.emptyAbove.has(p.id) ? ("EMPTY" as const) : null;
    const holders = p.holderIds.flatMap((id) => people.get(id) ?? []);
    if (!holders.length) { rows.push({ ...base, ...line, key: p.id, employeeId: null, name: null, seat: "VACANT", actingUntil: null, problem }); continue; }
    for (const e of holders) {
      const acting = w.acting.find((a) => a.employeeId === e.id && a.positionId === p.id);
      const own = { ...base, key: `${p.id}:${e.id}`, employeeId: e.id, name: e.name, actingUntil: acting?.to ?? null };
      // Beside their own position they answer along that position's line.
      if (e.positionId !== p.id) { rows.push({ ...own, ...line, seat: acting ? "ACTING" : "EXTRA", problem }); continue; }
      const cell = w.matrix[e.id]?.administrative, seat = e.isActing ? ("ACTING" as const) : ("OWN" as const);
      if (cell?.status === "CONFLICT") rows.push({ ...own, seat, boss: null, bossPositionId: null, source: "RULE", since: null, problem: "CONFLICT" });
      else if (cell?.status === "FOUND" && (cell.source === "RULE" || cell.source === "PERSON_SETTING")) rows.push({ ...own, seat, boss: cell.label, bossPositionId: cell.positionId, source: "RULE", since: cell.from, problem: null });
      else if (cell?.status === "FOUND" && cell.source === "PERSON_LINE") {
        const above = seats.get(cell.positionId ?? "");
        rows.push({ ...own, seat, boss: cell.label, bossPositionId: cell.positionId, source: "PERSON", since: dates.people[e.id] ?? null, problem: above && !above.isGovernance && !above.holderIds.length ? "EMPTY" : null });
      } else rows.push({ ...own, ...line, seat, problem });
    }
  }
  // Working here without a position in use: nobody is worked out for them unless they have a line or rule of their own.
  const placed = new Set(rows.map((r) => r.employeeId));
  for (const e of w.people) {
    if (e.isBoard || placed.has(e.id) || (e.status !== "ACTIVE" && e.status !== "ON_LEAVE")) continue;
    const cell = w.matrix[e.id]?.administrative, found = cell?.status === "FOUND" ? cell : null, own = found?.source === "PERSON_LINE";
    rows.push({
      key: `:${e.id}`, positionId: null, title: "No position", code: null, departmentId: e.departmentId ?? "", department: departments.get(e.departmentId ?? "") ?? "", employeeId: e.id, name: e.name, seat: "OWN", actingUntil: null, planned: [],
      boss: found?.label ?? null, bossPositionId: found?.positionId ?? null, source: !found ? "POSITION" : own ? "PERSON" : "RULE", since: own ? dates.people[e.id] ?? null : found?.from ?? null, problem: "NO_POSITION",
    });
  }
  return rows.sort((a, b) => a.department.localeCompare(b.department) || a.title.localeCompare(b.title) || (a.code ?? "").localeCompare(b.code ?? "") || (a.name ?? "").localeCompare(b.name ?? ""));
}

export const ASSIGNMENT_FILTERS = { all: "Everyone", problems: "No manager, or needs fixing", vacant: "Vacant positions", acting: "Acting and extra positions", own: "Own reporting line or rule", planned: "Changes planned" } as const;
export type AssignmentFilter = keyof typeof ASSIGNMENT_FILTERS;

export function filterAssignments(rows: readonly AssignmentRow[], f: { query: string; departments: ReadonlySet<string> | null; bossPositionId: string; show: AssignmentFilter }): AssignmentRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) =>
    (!q || `${r.name ?? "vacant"} ${r.title} ${r.code ?? ""} ${r.department}`.toLowerCase().includes(q))
    && (!f.departments || f.departments.has(r.departmentId))
    && (!f.bossPositionId || r.bossPositionId === f.bossPositionId)
    && (f.show === "all" || (f.show === "problems" ? r.problem !== null : f.show === "vacant" ? r.seat === "VACANT" : f.show === "acting" ? r.seat === "ACTING" || r.seat === "EXTRA" : f.show === "own" ? r.source !== "POSITION" : r.planned.length > 0)));
}

/** A department with everything under it. */
export function withBranch(departments: readonly { id: string; parentId: string | null }[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const d of departments) if (d.parentId && out.has(d.parentId) && !out.has(d.id)) { out.add(d.id); grew = true; }
  }
  return out;
}

/** The chosen positions as lines to one manager, without those that cannot or need not move. */
export function bulkLines(positions: readonly { id: string; reportsToPositionId: string | null }[], chosen: readonly string[], managerId: string | null) {
  const picked = positions.filter((p) => chosen.includes(p.id));
  const others = picked.filter((p) => p.id !== managerId);
  const lines = others.filter((p) => p.reportsToPositionId !== managerId).map((p) => ({ positionId: p.id, from: p.reportsToPositionId, reportsToPositionId: managerId }));
  return { lines, already: others.length - lines.length, self: picked.length !== others.length };
}
