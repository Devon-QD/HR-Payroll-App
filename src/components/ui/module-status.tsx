import { cn } from "@/lib/utils";
import type { ModuleStatus } from "@/src/types/module-status";
import { MODULE_STATUS_LABELS } from "@/src/types/module-status";

const statusDotClass: Record<ModuleStatus, string> = {
  operational: "bg-success",
  degraded: "bg-warning",
  unavailable: "bg-destructive",
};

const statusTextClass: Record<ModuleStatus, string> = {
  operational: "text-success",
  degraded: "text-warning-foreground dark:text-warning",
  unavailable: "text-destructive",
};

type ModuleStatusIndicatorProps = {
  status: ModuleStatus;
  label?: string;
  showLabel?: boolean;
  className?: string;
  size?: "sm" | "md";
};

export function ModuleStatusIndicator({
  status,
  label,
  showLabel = true,
  className,
  size = "md",
}: ModuleStatusIndicatorProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2",
        size === "sm" ? "text-xs" : "text-sm",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "rounded-full",
          size === "sm" ? "size-1.5" : "size-2",
          statusDotClass[status],
        )}
      />
      {showLabel && (
        <span className={cn("font-medium", statusTextClass[status])}>
          {label ?? MODULE_STATUS_LABELS[status]}
        </span>
      )}
      <span className="sr-only">{label ?? MODULE_STATUS_LABELS[status]}</span>
    </span>
  );
}
