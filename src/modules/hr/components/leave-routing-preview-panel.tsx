import type { LeaveRoutingPreview } from "@/src/modules/hr/lib/leave-routing-preview";
import { cn } from "@/lib/utils";

type LeaveRoutingPreviewPanelProps = {
  preview: LeaveRoutingPreview;
  title?: string;
  className?: string;
};

export function LeaveRoutingPreviewPanel({
  preview,
  title = "Leave routing preview",
  className,
}: LeaveRoutingPreviewPanelProps) {
  return (
    <div className={cn("border border-border p-4", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold tracking-wide uppercase">{title}</p>
        <p className="text-xs text-muted-foreground">
          Source: {preview.appliesLabel}
        </p>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Resolved from the org chart (who) and leave category pipelines (what).
      </p>

      {preview.holderSupervisors && preview.holderSupervisors.length > 0 ? (
        <div className="mt-3 border border-border p-3">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Effective supervisor per employee
          </p>
          <ul className="mt-2 space-y-1.5">
            {preview.holderSupervisors.map((holder) => (
              <li key={holder.employeeId} className="text-sm">
                <p
                  className={cn(
                    "font-medium",
                    !holder.ok && "text-warning-foreground dark:text-warning",
                  )}
                >
                  {holder.employeeName}
                  {holder.isActing ? " (acting)" : ""}
                  {holder.usedAssignmentReportingOverride
                    ? " · override"
                    : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  → {holder.supervisorLabel}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ul className="mt-3 space-y-2">
        {preview.categories.map((category) => (
          <li key={category.category} className="text-sm">
            <p
              className={cn(
                "font-medium tabular-nums",
                !category.ok && "text-warning-foreground dark:text-warning",
              )}
            >
              {category.line}
            </p>
            <p className="text-xs text-muted-foreground">
              {category.kindLabel}
              {category.issue ? ` · ${category.issue}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
