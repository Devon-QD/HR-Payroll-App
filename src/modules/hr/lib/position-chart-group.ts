/**
 * Position chart grouping — Board/governance unit display + leave skip rules.
 * Keep free of Prisma client imports.
 */

export const POSITION_CHART_GROUPS = ["GOVERNANCE"] as const;

export type PositionChartGroupCode = (typeof POSITION_CHART_GROUPS)[number];

/** Synthetic chart node id for the collapsed Board unit. */
export const GOVERNANCE_CHART_UNIT_ID = "__chart_group_governance__";

export const GOVERNANCE_CHART_UNIT_TITLE = "Board of Directors";

export function isPositionChartGroup(
  value: unknown,
): value is PositionChartGroupCode {
  return (
    typeof value === "string" &&
    (POSITION_CHART_GROUPS as readonly string[]).includes(value)
  );
}

export function isGovernanceChartGroup(
  value: string | null | undefined,
): boolean {
  return value === "GOVERNANCE";
}

export function isGovernanceChartUnitId(positionId: string): boolean {
  return positionId === GOVERNANCE_CHART_UNIT_ID;
}
