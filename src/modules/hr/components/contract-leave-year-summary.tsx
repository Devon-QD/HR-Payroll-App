import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatContractLeaveYearPeriodLabel } from "@/src/modules/hr/lib/contract-leave-years";
import {
  formatStoredLeaveDaysDisplay,
  formatTotalVacationAndAdditional,
  isCurrentContractLeaveYearPeriod,
  personalLeaveModeLabel,
} from "@/src/modules/hr/components/contract-leave-year-display";

export type ContractLeaveYearSummaryRow = {
  yearIndex: number;
  periodStart: string;
  periodEnd: string | null;
  vacationDays: string | null;
  personalDays: string | null;
  additionalVacationDays: string | null;
  sickDays: string | null;
};

function periodLabel(row: ContractLeaveYearSummaryRow): string {
  return formatContractLeaveYearPeriodLabel(
    new Date(`${row.periodStart}T00:00:00.000Z`),
    row.periodEnd ? new Date(`${row.periodEnd}T00:00:00.000Z`) : null,
  );
}

function PersonalModeBadge({
  personalDays,
}: {
  personalDays: string | null;
}) {
  const mode = personalLeaveModeLabel(personalDays);
  return (
    <Badge
      variant="outline"
      className={cn(
        "border-border font-normal",
        mode.variant === "success" && "border-success/30 text-success",
      )}
    >
      {mode.label}
    </Badge>
  );
}

export function ContractLeaveYearSummary({
  rows,
  title = "Configured contract years",
  compact = false,
}: {
  rows: ContractLeaveYearSummaryRow[];
  title?: string;
  compact?: boolean;
}) {
  if (rows.length === 0) {
    return null;
  }

  return (
    <div className={cn("space-y-3", !compact && "border-t border-border pt-6")}>
      <div>
        <h3
          className={cn(
            "font-semibold tracking-wide uppercase text-foreground",
            compact ? "text-xs" : "text-sm",
          )}
        >
          {title}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Per-year figures saved on this contract. Personal days slice vacation
          when set.
        </p>
      </div>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="px-2 py-2 font-medium">Year</th>
              <th className="px-2 py-2 font-medium">Period</th>
              <th className="px-2 py-2 text-right font-medium">Vacation</th>
              <th className="px-2 py-2 text-right font-medium">Personal</th>
              <th className="px-2 py-2 text-right font-medium">Additional</th>
              <th className="px-2 py-2 text-right font-medium">Sick</th>
              <th className="px-2 py-2 text-right font-medium">Total vac</th>
              <th className="px-2 py-2 font-medium">Personal mode</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isCurrent = isCurrentContractLeaveYearPeriod(
                row.periodStart,
                row.periodEnd,
              );
              return (
                <tr
                  key={row.yearIndex}
                  className={cn(
                    "border-b border-border last:border-b-0",
                    isCurrent && "bg-success/8",
                  )}
                >
                  <td
                    className={cn(
                      "px-2 py-3 font-medium tabular-nums",
                      isCurrent && "text-success",
                    )}
                  >
                    {row.yearIndex}
                  </td>
                  <td className="px-2 py-3 text-xs text-muted-foreground">
                    {periodLabel(row)}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums">
                    {formatStoredLeaveDaysDisplay(row.vacationDays)}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums">
                    {formatStoredLeaveDaysDisplay(row.personalDays)}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums">
                    {formatStoredLeaveDaysDisplay(row.additionalVacationDays)}
                  </td>
                  <td className="px-2 py-3 text-right tabular-nums">
                    {formatStoredLeaveDaysDisplay(row.sickDays)}
                  </td>
                  <td className="px-2 py-3 text-right font-medium tabular-nums">
                    {formatTotalVacationAndAdditional(
                      row.vacationDays,
                      row.additionalVacationDays,
                    )}
                  </td>
                  <td className="px-2 py-3">
                    <PersonalModeBadge personalDays={row.personalDays} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 md:hidden">
        {rows.map((row) => {
          const isCurrent = isCurrentContractLeaveYearPeriod(
            row.periodStart,
            row.periodEnd,
          );
          return (
            <div
              key={row.yearIndex}
              className={cn(
                "space-y-3 rounded-xl border border-border p-3",
                isCurrent && "border-success/40 bg-success/8",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p
                  className={cn(
                    "text-sm font-medium tabular-nums",
                    isCurrent && "text-success",
                  )}
                >
                  Year {row.yearIndex}
                </p>
                {isCurrent ? (
                  <Badge
                    variant="outline"
                    className="border-success/30 text-success"
                  >
                    Current period
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">{periodLabel(row)}</p>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div>
                  <dt className="text-muted-foreground">Vacation</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">
                    {formatStoredLeaveDaysDisplay(row.vacationDays)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Personal</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">
                    {formatStoredLeaveDaysDisplay(row.personalDays)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Additional</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">
                    {formatStoredLeaveDaysDisplay(row.additionalVacationDays)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Sick</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">
                    {formatStoredLeaveDaysDisplay(row.sickDays)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Total vac</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">
                    {formatTotalVacationAndAdditional(
                      row.vacationDays,
                      row.additionalVacationDays,
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Personal mode</dt>
                  <dd className="mt-1">
                    <PersonalModeBadge personalDays={row.personalDays} />
                  </dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>
    </div>
  );
}