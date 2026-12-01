"use client";

import { HelpHint } from "@/src/components/ui/help-hint";
import type { OrganizationHierarchyHealth } from "@/src/modules/hr/lib/organization-hierarchy-health";
import { cn } from "@/lib/utils";

type OrganizationHierarchyHealthPanelProps = {
  health: OrganizationHierarchyHealth;
  onSelectPosition?: (positionId: string) => void;
  className?: string;
};

export function OrganizationHierarchyHealthPanel({
  health,
  onSelectPosition,
  className,
}: OrganizationHierarchyHealthPanelProps) {
  if (health.issueCount === 0) {
    return (
      <div className={cn("rounded-xl border border-border p-4", className)}>
        <p className="text-[0.9375rem] font-semibold text-heading">
          Hierarchy health
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Reporting lines look complete for leave supervisor routing.
        </p>
      </div>
    );
  }

  const shown = health.issues.slice(0, 8);

  return (
    <div className={cn("rounded-xl border border-border p-4", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[0.9375rem] font-semibold text-heading">
          Hierarchy health
        </p>
        <p className="text-xs text-muted-foreground">
          {health.issueCount} issue{health.issueCount === 1 ? "" : "s"}
          {health.summary.missingReportsTo
            ? ` · ${health.summary.missingReportsTo} missing reports-to`
            : ""}
          {health.summary.vacantSupervisor
            ? ` · ${health.summary.vacantSupervisor} vacant supervisor`
            : ""}
          {health.summary.contractSeatMismatches
            ? ` · ${health.summary.contractSeatMismatches} contract seat mismatch`
            : ""}
        </p>
      </div>
      <HelpHint label="Why this matters" className="mt-1">
        Gaps here block automated leave routing for supervisor / reporting-line
        steps. Contract seat mismatches mean the chart follows the live contract
        while the assignment cache still disagrees.
      </HelpHint>

      <ul className="mt-3 space-y-2">
        {shown.map((issue) => (
          <li key={`${issue.kind}-${issue.positionId}`} className="text-sm">
            {onSelectPosition ? (
              <button
                type="button"
                className="text-left font-medium hover:underline"
                onClick={() => onSelectPosition(issue.positionId)}
              >
                {issue.positionTitle}
              </button>
            ) : (
              <span className="font-medium">{issue.positionTitle}</span>
            )}
            <span className="text-muted-foreground">
              {" "}
              · {issue.departmentName}
            </span>
            <p className="text-xs text-muted-foreground">{issue.detail}</p>
          </li>
        ))}
      </ul>

      {health.issues.length > shown.length ? (
        <p className="mt-2 text-xs text-muted-foreground">
          +{health.issues.length - shown.length} more — fix reporting lines under
          Structure.
        </p>
      ) : null}
    </div>
  );
}
