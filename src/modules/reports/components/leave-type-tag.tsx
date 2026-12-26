import { LEAVE_COLOURS } from "@/src/modules/hr/lib/leave-colours";
import { formatDays, type ReportLeaveType } from "@/src/modules/reports/lib/leave-report-math";

/** The chart colour of a leave type (the shared leave colours). */
export function typeColour(type: Pick<ReportLeaveType, "colour"> | undefined): string {
  return type?.colour ?? LEAVE_COLOURS.other;
}

/** A soft wash of the type's colour, for group headers and tags. */
export function typeTint(type: Pick<ReportLeaveType, "colour"> | undefined, percent = 12): string {
  return `color-mix(in oklab, ${typeColour(type)} ${percent}%, transparent)`;
}

/**
 * The leave type as a label: a colour bar, the name in text ink and "Unpaid"
 * when it is. The name always carries the meaning; the colour only helps.
 */
export function LeaveTypeTag({
  type,
  size = "sm",
}: {
  type: ReportLeaveType | undefined;
  size?: "sm" | "md";
}) {
  const colour = typeColour(type);
  return (
    <span
      data-testid="leave-type-tag"
      className={
        size === "md"
          ? "inline-flex items-center gap-2 rounded-md border py-1 pl-2 pr-2.5 text-sm font-semibold text-heading [print-color-adjust:exact]"
          : "inline-flex items-center gap-1.5 rounded-md border py-0.5 pl-1.5 pr-2 text-xs font-semibold text-foreground [print-color-adjust:exact]"
      }
      style={{
        background: typeTint(type, 12),
        borderColor: `color-mix(in oklab, ${colour} 40%, var(--border))`,
      }}
    >
      <span aria-hidden className={size === "md" ? "h-4 w-1 rounded-full" : "h-3 w-1 rounded-full"} style={{ background: colour }} />
      {type?.name ?? "Leave"}
      {type && !type.isPaid ? <span className="font-normal text-muted-foreground">· Unpaid</span> : null}
    </span>
  );
}

/**
 * Days by leave type at a glance: one bar split by type, and each type's
 * label with its days and share underneath.
 */
export function LeaveTypeSplit({
  items,
}: {
  items: { type: ReportLeaveType; days: number }[];
}) {
  const shown = items.filter((item) => item.days > 0);
  const total = shown.reduce((sum, item) => sum + item.days, 0);
  if (total === 0) return null;
  const share = (days: number) => Math.round((days / total) * 100);
  return (
    <div className="space-y-2.5" data-testid="leave-type-split">
      <div
        role="img"
        aria-label={shown.map((item) => `${item.type.name} ${formatDays(item.days)} days`).join(", ")}
        className="flex h-3 w-full gap-0.5 overflow-hidden rounded-[4px] [print-color-adjust:exact]"
      >
        {shown.map((item) => (
          <span
            key={item.type.id}
            className="h-full first:rounded-l-[4px] last:rounded-r-[4px]"
            style={{ width: `${(item.days / total) * 100}%`, minWidth: 4, background: typeColour(item.type) }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {shown.map((item) => (
          <li key={item.type.id} className="flex items-center gap-2" data-testid="leave-type-split-item">
            <LeaveTypeTag type={item.type} />
            <span className="font-semibold tabular-nums text-foreground">
              {formatDays(item.days)} {item.days === 1 ? "day" : "days"}
            </span>
            <span className="tabular-nums text-muted-foreground">{share(item.days)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
