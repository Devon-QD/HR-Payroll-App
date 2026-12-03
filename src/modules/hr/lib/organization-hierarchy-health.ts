/**
 * Hierarchy health derived from organization chart data.
 * Surfaces gaps that break IMMEDIATE_SUPERVISOR / reporting-line leave routing.
 */

import type { OrganizationChartData, OrganizationChartPosition } from "@/src/modules/hr/data/get-organization-chart";
import { flattenOrganizationPositions } from "@/src/modules/hr/lib/organization-chart-view";
import { isGovernanceChartGroup } from "@/src/modules/hr/lib/position-chart-group";

export type HierarchyHealthIssueKind =
  | "MISSING_REPORTS_TO"
  | "BROKEN_REPORTS_TO"
  | "VACANT_SUPERVISOR"
  | "VACANT_POSITION"
  | "CONTRACT_SEAT_MISMATCH";

export type HierarchyHealthIssue = {
  kind: HierarchyHealthIssueKind;
  positionId: string;
  positionTitle: string;
  departmentName: string;
  detail: string;
};

export type OrganizationHierarchyHealth = {
  issueCount: number;
  issues: HierarchyHealthIssue[];
  summary: {
    missingReportsTo: number;
    brokenReportsTo: number;
    vacantSupervisor: number;
    vacantPositions: number;
    contractSeatMismatches: number;
  };
};

function flattenAll(
  data: OrganizationChartData,
): OrganizationChartPosition[] {
  return [...flattenOrganizationPositions(data).values()];
}

/**
 * True roots (org head) may omit reportsTo. Treat multiple root-like positions
 * without reportsTo as gaps except when they have no parent candidate and are
 * marked as chart roots with direct reports (likely GM).
 */
export function buildOrganizationHierarchyHealth(
  data: OrganizationChartData,
): OrganizationHierarchyHealth {
  const all = flattenAll(data);
  const byId = new Map(all.map((position) => [position.id, position]));
  const rootIds = new Set(data.rootPositions.map((position) => position.id));
  const issues: HierarchyHealthIssue[] = [];

  for (const position of all) {
    if (!position.isActive) {
      continue;
    }

    // Everyone in it reports to someone of their own: no gap.
    const everyHolderHasOwnLine =
      position.holders.length > 0 &&
      position.holders.every((holder) => holder.reportsToPositionId && byId.has(holder.reportsToPositionId));

    if (!position.reportsToPositionId) {
      if (everyHolderHasOwnLine) {
        // fall through to the vacancy check below
      } else {
      const isPrimaryRoot =
        rootIds.has(position.id) && data.rootPositions.length === 1;
      if (!isPrimaryRoot) {
        issues.push({
          kind: "MISSING_REPORTS_TO",
          positionId: position.id,
          positionTitle: position.title,
          departmentName: position.departmentName,
          detail: rootIds.has(position.id)
            ? "Listed as a root with no reports-to link (multiple roots)."
            : "No reports-to position configured.",
        });
      }
      }
    } else if (!byId.has(position.reportsToPositionId)) {
      issues.push({
        kind: "BROKEN_REPORTS_TO",
        positionId: position.id,
        positionTitle: position.title,
        departmentName: position.departmentName,
        detail: "Reports-to points at a missing or inactive position.",
      });
    } else {
      const supervisor = byId.get(position.reportsToPositionId)!;
      // Reporting to the Board is normal (Board members sit outside HR).
      if (supervisor.holders.length === 0 && !isGovernanceChartGroup(supervisor.chartGroup) && !supervisor.isChartUnit) {
        issues.push({
          kind: "VACANT_SUPERVISOR",
          positionId: position.id,
          positionTitle: position.title,
          departmentName: position.departmentName,
          detail: `Supervisor seat “${supervisor.title}” is vacant.`,
        });
      }
    }

    if (
      position.holders.length === 0 &&
      !isGovernanceChartGroup(position.chartGroup)
    ) {
      issues.push({
        kind: "VACANT_POSITION",
        positionId: position.id,
        positionTitle: position.title,
        departmentName: position.departmentName,
        detail: "Position has no current incumbent.",
      });
    }
  }

  for (const mismatch of data.contractSeatMismatches ?? []) {
    const contractSeat = byId.get(mismatch.contractPositionId);
    issues.push({
      kind: "CONTRACT_SEAT_MISMATCH",
      positionId: mismatch.contractPositionId,
      positionTitle:
        mismatch.contractPositionTitle ??
        mismatch.effectiveTitle ??
        "Contract position",
      departmentName: contractSeat?.departmentName ?? "—",
      detail: `${mismatch.employeeName} (${mismatch.employeeNumber}) is seated on “${
        mismatch.assignmentPositionTitle ?? "unassigned"
      }” but the live contract is “${
        mismatch.contractPositionTitle ?? mismatch.effectiveTitle ?? "unknown"
      }”. Chart follows the contract.`,
    });
  }

  issues.sort((left, right) =>
    left.positionTitle.localeCompare(right.positionTitle),
  );

  const summary = {
    missingReportsTo: issues.filter((item) => item.kind === "MISSING_REPORTS_TO")
      .length,
    brokenReportsTo: issues.filter((item) => item.kind === "BROKEN_REPORTS_TO")
      .length,
    vacantSupervisor: issues.filter((item) => item.kind === "VACANT_SUPERVISOR")
      .length,
    vacantPositions: issues.filter((item) => item.kind === "VACANT_POSITION")
      .length,
    contractSeatMismatches: issues.filter(
      (item) => item.kind === "CONTRACT_SEAT_MISMATCH",
    ).length,
  };

  return {
    issueCount: issues.length,
    issues,
    summary,
  };
}
