import type { ComponentType } from "react";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  InfoIcon,
  OctagonAlertIcon,
} from "lucide-react";

import type { Severity } from "@/src/types/severity";

export const severityIconMap = {
  success: CheckCircle2Icon,
  information: InfoIcon,
  warning: AlertTriangleIcon,
  error: AlertCircleIcon,
  critical: OctagonAlertIcon,
} as const satisfies Record<Severity, ComponentType<{ className?: string }>>;

export const severityAccentClass: Record<Severity, string> = {
  success: "text-success",
  information: "text-info",
  warning: "text-warning-ink",
  error: "text-destructive",
  critical: "text-destructive",
};

/** Maps severity → `.nx-icon-badge` data-tone. */
export const severityBadgeTone: Record<
  Severity,
  "success" | "info" | "warning" | "danger" | "neutral"
> = {
  success: "success",
  information: "info",
  warning: "warning",
  error: "danger",
  critical: "danger",
};
