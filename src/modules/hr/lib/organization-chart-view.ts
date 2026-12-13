import type {
  OrganizationChartData,
  OrganizationChartPosition,
} from "@/src/modules/hr/data/get-organization-chart";
import { isGovernanceChartUnitId } from "@/src/modules/hr/lib/position-chart-group";

function visitPosition(
  position: OrganizationChartPosition,
  map: Map<string, OrganizationChartPosition>,
) {
  if (map.has(position.id)) {
    return;
  }

  map.set(position.id, position);

  for (const child of position.directReports) {
    visitPosition(child, map);
  }
}

export function flattenOrganizationPositions(
  data: OrganizationChartData,
): Map<string, OrganizationChartPosition> {
  const map = new Map<string, OrganizationChartPosition>();

  for (const position of data.rootPositions) {
    visitPosition(position, map);
  }

  for (const position of data.unassignedPositions) {
    visitPosition(position, map);
  }

  return map;
}

/** Eligible reports-to options for a position (excludes self and descendants). */
export function getEligibleReportingManagers(
  positionId: string,
  positionMap: Map<string, OrganizationChartPosition>,
): OrganizationChartPosition[] {
  const childrenByParent = new Map<string, string[]>();

  for (const position of positionMap.values()) {
    if (!position.reportsToPositionId) {
      continue;
    }

    const children = childrenByParent.get(position.reportsToPositionId) ?? [];
    children.push(position.id);
    childrenByParent.set(position.reportsToPositionId, children);
  }

  const descendants = new Set<string>();
  const queue = [...(childrenByParent.get(positionId) ?? [])];

  while (queue.length > 0) {
    const current = queue.shift()!;

    if (descendants.has(current)) {
      continue;
    }

    descendants.add(current);
    queue.push(...(childrenByParent.get(current) ?? []));
  }

  const excluded = new Set([positionId, ...descendants]);

  return [...positionMap.values()]
    .filter(
      (position) =>
        position.isActive &&
        !excluded.has(position.id) &&
        !isGovernanceChartUnitId(position.id) &&
        !position.isChartUnit,
    )
    .sort((left, right) => {
      const departmentCompare = left.departmentName.localeCompare(
        right.departmentName,
      );

      if (departmentCompare !== 0) {
        return departmentCompare;
      }

      return left.title.localeCompare(right.title);
    });
}
