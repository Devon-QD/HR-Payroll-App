/** Who in a team is away, today and soon. Dates only: never the kind of leave. Pure. */
export const TEAM_AWAY_AHEAD_DAYS = 30;

export type TeamAwayRow = { employeeId: string; name: string; startDate: string; endDate: string };
export type TeamAway = { today: TeamAwayRow[]; soon: TeamAwayRow[] };

export function teamAway(rows: readonly TeamAwayRow[], today: string): TeamAway {
  const byStart = [...rows].filter((r) => r.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
  // Two requests that overlap today are one absence; the later end is when they are back.
  const now = new Map<string, TeamAwayRow>();
  for (const row of byStart.filter((r) => r.startDate <= today)) {
    const seen = now.get(row.employeeId);
    if (!seen || row.endDate > seen.endDate) now.set(row.employeeId, row);
  }
  return { today: [...now.values()], soon: byStart.filter((r) => r.startDate > today) };
}
