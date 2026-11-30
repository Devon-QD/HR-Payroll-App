/**
 * Collapse GOVERNANCE positions into a single Board unit for chart display.
 */

import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import {
  GOVERNANCE_CHART_UNIT_ID,
  GOVERNANCE_CHART_UNIT_TITLE,
  isGovernanceChartGroup,
  isGovernanceChartUnitId,
} from "@/src/modules/hr/lib/position-chart-group";

function clonePosition(
  position: OrganizationChartPosition,
): OrganizationChartPosition {
  return {
    ...position,
    holders: [...position.holders],
    overrideReports: [...(position.overrideReports ?? [])],
    directReports: position.directReports.map(clonePosition),
  };
}

function collectAll(
  roots: OrganizationChartPosition[],
): OrganizationChartPosition[] {
  const list: OrganizationChartPosition[] = [];
  const visit = (node: OrganizationChartPosition) => {
    list.push(node);
    for (const child of node.directReports) {
      visit(child);
    }
  };
  for (const root of roots) {
    visit(root);
  }
  return list;
}

/**
 * Returns a chart forest where governance seats are children of a synthetic
 * Board unit. Non-governance positions that reported to a governance seat are
 * re-parented to the Board unit (display only).
 */
export function aggregateGovernanceChartUnits(input: {
  rootPositions: OrganizationChartPosition[];
  unassignedPositions: OrganizationChartPosition[];
}): {
  rootPositions: OrganizationChartPosition[];
  unassignedPositions: OrganizationChartPosition[];
  governanceMemberIds: string[];
} {
  const all = [
    ...collectAll(input.rootPositions),
    ...collectAll(input.unassignedPositions),
  ];
  const byId = new Map(all.map((position) => [position.id, position]));
  const governance = all.filter((position) =>
    isGovernanceChartGroup(position.chartGroup),
  );

  if (governance.length === 0) {
    return {
      rootPositions: input.rootPositions.map(clonePosition),
      unassignedPositions: input.unassignedPositions.map(clonePosition),
      governanceMemberIds: [],
    };
  }

  const governanceIds = new Set(governance.map((position) => position.id));
  const governanceMembers = governance.map((position) => {
    const cloned = clonePosition(position);
    // Members shown under Board unit; their ops direct-reports move up.
    cloned.directReports = [];
    return cloned;
  });

  const boardUnit: OrganizationChartPosition = {
    id: GOVERNANCE_CHART_UNIT_ID,
    title: GOVERNANCE_CHART_UNIT_TITLE,
    code: "BOARD",
    description: "Governing body (not used for staff leave authorization)",
    departmentId: governance[0]!.departmentId,
    departmentName: governance[0]!.departmentName,
    reportsToPositionId: null,
    chartGroup: "GOVERNANCE",
    isActive: true,
    updatedAt: new Date(0).toISOString(),
    isChartUnit: true,
    holders: [],
    overrideReports: [],
    directReports: governanceMembers.sort((a, b) =>
      a.title.localeCompare(b.title),
    ),
  };

  function rebuild(
    node: OrganizationChartPosition,
  ): OrganizationChartPosition | null {
    if (governanceIds.has(node.id)) {
      return null;
    }

    const rebuiltChildren: OrganizationChartPosition[] = [];
    for (const child of node.directReports) {
      const next = rebuild(child);
      if (next) {
        rebuiltChildren.push(next);
      }
    }

    return {
      ...node,
      holders: [...node.holders],
      overrideReports: [...(node.overrideReports ?? [])],
      directReports: rebuiltChildren,
    };
  }

  const rootPositions: OrganizationChartPosition[] = [boardUnit];
  for (const root of input.rootPositions) {
    const next = rebuild(root);
    if (next) {
      rootPositions.push(next);
    }
  }

  // Non-governance positions whose manager was governance: attach under Board
  // with their full ops subtree intact (governance seats stay stripped).
  for (const position of all) {
    if (governanceIds.has(position.id)) {
      continue;
    }
    if (
      position.reportsToPositionId &&
      governanceIds.has(position.reportsToPositionId)
    ) {
      const already =
        collectAll(rootPositions).some((item) => item.id === position.id) ||
        boardUnit.directReports.some((item) => item.id === position.id);
      if (!already) {
        const rebuilt = rebuild(position);
        if (rebuilt) {
          boardUnit.directReports.push(rebuilt);
        }
      }
    }
  }

  const idsAlreadyShown = new Set(
    collectAll(rootPositions).map((position) => position.id),
  );

  const unassignedPositions: OrganizationChartPosition[] = [];
  for (const position of input.unassignedPositions) {
    if (governanceIds.has(position.id) || idsAlreadyShown.has(position.id)) {
      continue;
    }
    const next = rebuild(position);
    if (next) {
      unassignedPositions.push(next);
    }
  }

  // Silence unused — byId kept for future parent lookups
  void byId;

  return {
    rootPositions,
    unassignedPositions,
    governanceMemberIds: [...governanceIds],
  };
}

/**
 * Board unit children are two classes: governance member seats vs ops
 * attachments (e.g. GM) that were re-parented for display.
 */
export function partitionBoardUnitReports(
  directReports: OrganizationChartPosition[],
): {
  governanceMembers: OrganizationChartPosition[];
  opsAttachments: OrganizationChartPosition[];
} {
  const governanceMembers: OrganizationChartPosition[] = [];
  const opsAttachments: OrganizationChartPosition[] = [];

  for (const child of directReports) {
    if (isGovernanceChartGroup(child.chartGroup) && !child.isChartUnit) {
      governanceMembers.push(child);
    } else {
      opsAttachments.push(child);
    }
  }

  return { governanceMembers, opsAttachments };
}

/**
 * When `includeBoardMembers` is false, strip individual GOVERNANCE seats under
 * the Board unit (ops reports stay). When true, leave the forest as aggregated.
 */
export function applyBoardMemberVisibility(
  roots: OrganizationChartPosition[],
  includeBoardMembers: boolean,
): OrganizationChartPosition[] {
  if (includeBoardMembers) {
    return roots.map(clonePosition);
  }

  return roots.map(collapseGovernanceSeats);
}

function collapseGovernanceSeats(
  position: OrganizationChartPosition,
): OrganizationChartPosition {
  const children = position.directReports.map(collapseGovernanceSeats);

  if (isGovernanceChartUnitId(position.id) || position.isChartUnit) {
    const { opsAttachments } = partitionBoardUnitReports(children);
    return {
      ...position,
      holders: [...position.holders],
      overrideReports: [...(position.overrideReports ?? [])],
      directReports: opsAttachments,
    };
  }

  return {
    ...position,
    holders: [...position.holders],
    overrideReports: [...(position.overrideReports ?? [])],
    directReports: children,
  };
}
