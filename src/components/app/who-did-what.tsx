import { cn } from "@/lib/utils";
import { formatDisplayDateTime } from "@/src/lib/format";
import type { DidStep } from "@/src/lib/who-did-what";

/**
 * Names the people behind an action that takes more than one person:
 * "Created by A · 3 Dec 2026, 10:12", "Approved by B · …". Steps still to
 * come are listed in `waiting`, for example "Not posted yet".
 */
export function WhoDidWhat({
  steps,
  waiting = [],
  stacked = false,
  className,
}: {
  steps: readonly DidStep[];
  waiting?: readonly string[];
  /** One step per line, for table cells. */
  stacked?: boolean;
  className?: string;
}) {
  if (steps.length === 0 && waiting.length === 0) return null;
  return (
    <ul
      aria-label="Who did what"
      data-testid="who-did-what"
      className={cn(
        "flex text-xs text-muted-foreground",
        stacked ? "flex-col gap-y-0.5" : "flex-wrap gap-x-5 gap-y-1",
        className,
      )}
    >
      {steps.map((step, index) => (
        <li key={`${step.action}-${index}`}>
          {step.action}{" "}
          {step.name ? (
            <>
              by <span className="font-medium text-foreground">{step.name}</span>
            </>
          ) : (
            "(name not recorded)"
          )}
          {step.at ? ` · ${formatDisplayDateTime(step.at)}` : ""}
        </li>
      ))}
      {waiting.map((text) => (
        <li key={text}>{text}</li>
      ))}
    </ul>
  );
}
