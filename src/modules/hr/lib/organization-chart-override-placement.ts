/**
 * Display-only: move holders with an assignment reports-to override under that
 * manager as person nodes, so shared seats (e.g. two Clerical Assistants) can
 * appear under different branches. Leave routing already uses the same field.
 *
 * After distribution, seats emptied entirely by overrides are removed from the
 * tree (no leftover vacant card) unless they still anchor meaningful reports.
 * True vacancies (never had live holders) stay visible.
 */

import type { OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";

export type OrganizationChartOverrideReport =
  OrganizationChartPosition["overrideReports"][number];

function clonePosition(
  position: OrganizationChartPosition,
): OrganizationChartPosition {
  return {
    ...position,
    holders: position.holders.map((holder) => ({ ...holder })),
    overrideReports: (position.overrideReports ?? []).map((holder) => ({
      ...holder,
    })),
    directReports: position.directReports.map(clonePosition),
  };
}

function visit(
  positions: OrganizationChartPosition[],
  visitNode: (position: OrganizationChartPosition) => void,
) {
  for (const position of positions) {
    visitNode(position);
    visit(position.directReports, visitNode);
  }
}

/**
 * Drop seats that had every local holder relocated by override and no longer
 * need to appear as a card. Keep true vacancies and structural parents that
 * still have chart children (reports or override attachments).
 */
function pruneSeatsEmptiedByOverrides(
  positions: OrganizationChartPosition[],
  emptiedByOverride: ReadonlySet<string>,
): OrganizationChartPosition[] {
  const kept: OrganizationChartPosition[] = [];

  for (const position of positions) {
    position.directReports = pruneSeatsEmptiedByOverrides(
      position.directReports,
      emptiedByOverride,
    );

    const emptied = emptiedByOverride.has(position.id);
    const hasLocalHolders = position.holders.length > 0;
    const hasOverrideAttachments =
      (position.overrideReports?.length ?? 0) > 0;
    const hasStructuralChildren = position.directReports.length > 0;
    const isChartUnit = Boolean(position.isChartUnit);

    if (
      emptied &&
      !hasLocalHolders &&
      !hasOverrideAttachments &&
      !hasStructuralChildren &&
      !isChartUnit
    ) {
      continue;
    }

    kept.push(position);
  }

  return kept;
}

/**
 * Returns a cloned forest where holders with `reportsToPositionId` set are
 * removed from their seat card and listed on the manager as `overrideReports`.
 * Holders whose override target is missing from this forest stay on the seat.
 * Seats left with no local holders after overrides are omitted unless they
 * still carry reports or override attachments (true vacancies are kept).
 */
export function applyAssignmentOverrideChartPlacement(
  roots: OrganizationChartPosition[],
): OrganizationChartPosition[] {
  const cloned = roots.map(clonePosition);
  const byId = new Map<string, OrganizationChartPosition>();
  const emptiedByOverride = new Set<string>();

  visit(cloned, (position) => {
    byId.set(position.id, position);
    if (!position.overrideReports) {
      position.overrideReports = [];
    }
  });

  for (const position of byId.values()) {
    const staying: OrganizationChartPosition["holders"] = [];
    let movedAway = 0;

    for (const holder of position.holders) {
      const managerId = holder.reportsToPositionId;

      // A personal line equal to the position's own line is the usual line:
      // the person stays in their position's box.
      if (
        !managerId ||
        managerId === position.id ||
        managerId === position.reportsToPositionId ||
        !byId.has(managerId)
      ) {
        staying.push(holder);
        continue;
      }

      const manager = byId.get(managerId)!;
      manager.overrideReports.push({
        ...holder,
        seatPositionId: position.id,
        seatPositionTitle: position.title,
      });
      movedAway += 1;
    }

    position.holders = staying;

    if (movedAway > 0 && staying.length === 0) {
      emptiedByOverride.add(position.id);
    }
  }

  for (const position of byId.values()) {
    position.overrideReports.sort((left, right) =>
      left.employeeName.localeCompare(right.employeeName),
    );
  }

  return pruneSeatsEmptiedByOverrides(cloned, emptiedByOverride);
}
