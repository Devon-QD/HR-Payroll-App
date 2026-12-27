/** Dates out of order when someone is leaving, in words. Blank dates are fine. Pure. */
export function leaverDatesProblem({ notice, lastDay, endsOn }: { notice: string; lastDay: string; endsOn: string }): string | null {
  if (notice && lastDay && lastDay < notice) return "The last working day is before the day notice was given. Check both dates.";
  if (lastDay && endsOn && endsOn < lastDay) return "Employment ends before the last working day. Check both dates.";
  return null;
}
