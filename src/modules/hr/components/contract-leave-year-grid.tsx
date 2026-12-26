"use client";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  formatTotalVacationAndAdditional,
  isCurrentContractLeaveYearPeriod,
  personalLeaveModeLabel,
} from "@/src/modules/hr/components/contract-leave-year-display";
import {
  formatContractLeaveYearPeriodLabel,
  suggestAdditionalVacationDays,
  suggestedPersonalAllowanceForForm,
} from "@/src/modules/hr/lib/contract-leave-years";

export type ContractLeaveYearGridRow = {
  yearIndex: number;
  periodStart: string;
  periodEnd: string | null;
  vacationDays: string;
  personalDays: string;
  additionalVacationDays: string;
  sickDays: string;
};

function PersonalModeBadge({ personalDays }: { personalDays: string }) {
  const mode = personalLeaveModeLabel(personalDays);
  return (
    <Badge
      variant="outline"
      className={cn(
        "border-border text-xs font-normal",
        mode.variant === "success" && "border-success/30 text-success",
      )}
    >
      {mode.label}
    </Badge>
  );
}

function LeaveYearHiddenFields({
  prefix,
  row,
}: {
  prefix: string;
  row: ContractLeaveYearGridRow;
}) {
  return (
    <>
      <input
        type="hidden"
        name={`${prefix}.periodStart`}
        value={row.periodStart}
      />
      <input
        type="hidden"
        name={`${prefix}.periodEnd`}
        value={row.periodEnd ?? ""}
      />
    </>
  );
}

function NumberCellInput({
  id,
  name,
  value,
  placeholder,
  onChange,
  error,
  ariaLabel,
}: {
  id: string;
  name: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  error?: string;
  ariaLabel: string;
}) {
  return (
    <div className="min-w-[4.5rem]">
      <Input
        id={id}
        name={name}
        type="number"
        min="0"
        step="0.01"
        aria-label={ariaLabel}
        className="h-8 tabular-nums"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p className="mt-1 text-xs text-destructive">{error}</p>
      ) : null}
    </div>
  );
}

export function ContractLeaveYearGrid({
  rows,
  onChange,
  hireDate,
  milestoneCompletedYears,
  milestoneAdditionalDays,
  fieldErrors,
}: {
  rows: ContractLeaveYearGridRow[];
  onChange: (rows: ContractLeaveYearGridRow[]) => void;
  hireDate: string | null;
  milestoneCompletedYears: string;
  milestoneAdditionalDays: string;
  fieldErrors?: Record<string, string>;
}) {
  const afterCompletedYears =
    milestoneCompletedYears.trim() === ""
      ? null
      : Number(milestoneCompletedYears);
  const milestoneAdditionalDaysNumber =
    milestoneAdditionalDays.trim() === ""
      ? null
      : Number(milestoneAdditionalDays);

  function updateRow(
    yearIndex: number,
    patch: Partial<ContractLeaveYearGridRow>,
  ) {
    onChange(
      rows.map((row) =>
        row.yearIndex === yearIndex ? { ...row, ...patch } : row,
      ),
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-medium">Per contract year schedule</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Leave a box empty if it does not apply. Personal days come out of
          vacation days; they are not extra. Total vacation is worked out for
          you: vacation plus additional days.
        </p>
      </div>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[920px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="px-2 py-2 font-medium">Year</th>
              <th className="min-w-[11rem] px-2 py-2 font-medium">Period</th>
              <th className="px-2 py-2 font-medium">Vacation</th>
              <th className="px-2 py-2 font-medium">Personal</th>
              <th className="px-2 py-2 font-medium">Additional</th>
              <th className="px-2 py-2 font-medium">Sick</th>
              <th className="px-2 py-2 text-right font-medium">Total vac</th>
              <th className="px-2 py-2 font-medium">Personal mode</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const prefix = `leaveYear.${row.yearIndex}`;
              const periodLabel = formatContractLeaveYearPeriodLabel(
                new Date(`${row.periodStart}T00:00:00.000Z`),
                row.periodEnd
                  ? new Date(`${row.periodEnd}T00:00:00.000Z`)
                  : null,
              );
              const isCurrent = isCurrentContractLeaveYearPeriod(
                row.periodStart,
                row.periodEnd,
              );
              const totalVac = formatTotalVacationAndAdditional(
                row.vacationDays,
                row.additionalVacationDays,
              );
              const personalSuggestion = suggestedPersonalAllowanceForForm(
                row.vacationDays,
                row.personalDays,
              );
              const additionalSuggestion =
                row.additionalVacationDays.trim() === ""
                  ? suggestAdditionalVacationDays({
                      hireDate,
                      yearStart: row.periodStart,
                      afterCompletedYears: Number.isFinite(afterCompletedYears)
                        ? afterCompletedYears
                        : null,
                      additionalDays: Number.isFinite(
                        milestoneAdditionalDaysNumber,
                      )
                        ? milestoneAdditionalDaysNumber
                        : null,
                    })
                  : null;

              return (
                <tr
                  key={row.yearIndex}
                  className={cn(
                    "border-b border-border align-top last:border-b-0",
                    isCurrent && "bg-success/8",
                  )}
                >
                  <td className="px-2 py-3">
                    <LeaveYearHiddenFields prefix={prefix} row={row} />
                    <span
                      className={cn(
                        "font-medium tabular-nums",
                        isCurrent && "text-success",
                      )}
                    >
                      {row.yearIndex}
                    </span>
                    {isCurrent ? (
                      <p className="mt-1 text-xs font-medium uppercase tracking-wide text-success">
                        Current
                      </p>
                    ) : null}
                  </td>
                  <td className="px-2 py-3 text-xs text-muted-foreground">
                    {periodLabel}
                  </td>
                  <td className="px-2 py-3">
                    <NumberCellInput
                      id={`${prefix}.vacationDays`}
                      name={`${prefix}.vacationDays`}
                      value={row.vacationDays}
                      ariaLabel={`Year ${row.yearIndex} vacation days`}
                      error={fieldErrors?.[`${prefix}.vacationDays`]}
                      onChange={(value) =>
                        updateRow(row.yearIndex, { vacationDays: value })
                      }
                    />
                  </td>
                  <td className="px-2 py-3">
                    <NumberCellInput
                      id={`${prefix}.personalDays`}
                      name={`${prefix}.personalDays`}
                      value={row.personalDays}
                      placeholder={personalSuggestion ?? undefined}
                      ariaLabel={`Year ${row.yearIndex} personal days`}
                      error={fieldErrors?.[`${prefix}.personalDays`]}
                      onChange={(value) =>
                        updateRow(row.yearIndex, { personalDays: value })
                      }
                    />
                  </td>
                  <td className="px-2 py-3">
                    <NumberCellInput
                      id={`${prefix}.additionalVacationDays`}
                      name={`${prefix}.additionalVacationDays`}
                      value={row.additionalVacationDays}
                      placeholder={
                        additionalSuggestion != null
                          ? String(additionalSuggestion)
                          : undefined
                      }
                      ariaLabel={`Year ${row.yearIndex} additional vacation days`}
                      error={fieldErrors?.[`${prefix}.additionalVacationDays`]}
                      onChange={(value) =>
                        updateRow(row.yearIndex, {
                          additionalVacationDays: value,
                        })
                      }
                    />
                  </td>
                  <td className="px-2 py-3">
                    <NumberCellInput
                      id={`${prefix}.sickDays`}
                      name={`${prefix}.sickDays`}
                      value={row.sickDays}
                      ariaLabel={`Year ${row.yearIndex} sick days`}
                      error={fieldErrors?.[`${prefix}.sickDays`]}
                      onChange={(value) =>
                        updateRow(row.yearIndex, { sickDays: value })
                      }
                    />
                  </td>
                  <td className="px-2 py-3 text-right font-medium tabular-nums">
                    {totalVac}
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

      <div className="space-y-4 md:hidden">
        {rows.map((row) => {
          const prefix = `leaveYear.${row.yearIndex}`;
          const periodLabel = formatContractLeaveYearPeriodLabel(
            new Date(`${row.periodStart}T00:00:00.000Z`),
            row.periodEnd
              ? new Date(`${row.periodEnd}T00:00:00.000Z`)
              : null,
          );
          const isCurrent = isCurrentContractLeaveYearPeriod(
            row.periodStart,
            row.periodEnd,
          );
          const totalVac = formatTotalVacationAndAdditional(
            row.vacationDays,
            row.additionalVacationDays,
          );
          const personalSuggestion = suggestedPersonalAllowanceForForm(
            row.vacationDays,
            row.personalDays,
          );
          const additionalSuggestion =
            row.additionalVacationDays.trim() === ""
              ? suggestAdditionalVacationDays({
                  hireDate,
                  yearStart: row.periodStart,
                  afterCompletedYears: Number.isFinite(afterCompletedYears)
                    ? afterCompletedYears
                    : null,
                  additionalDays: Number.isFinite(milestoneAdditionalDaysNumber)
                    ? milestoneAdditionalDaysNumber
                    : null,
                })
              : null;

          return (
            <div
              key={row.yearIndex}
              className={cn(
                "space-y-3 rounded-xl border border-border p-3",
                isCurrent && "border-success/40 bg-success/8",
              )}
            >
              <LeaveYearHiddenFields prefix={prefix} row={row} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p
                  className={cn(
                    "text-sm font-medium tabular-nums",
                    isCurrent && "text-success",
                  )}
                >
                  Year {row.yearIndex}
                </p>
                <PersonalModeBadge personalDays={row.personalDays} />
              </div>
              <p className="text-xs text-muted-foreground">{periodLabel}</p>
              <p className="text-xs text-muted-foreground">
                Total vac{" "}
                <span className="font-semibold tabular-nums text-foreground">
                  {totalVac}
                </span>
              </p>

              <div>
                <FieldLabel htmlFor={`${prefix}.vacationDays`}>Vacation</FieldLabel>
                <Input
                  id={`${prefix}.vacationDays`}
                  name={`${prefix}.vacationDays`}
                  type="number"
                  min="0"
                  step="0.01"
                  className="mt-2 tabular-nums"
                  value={row.vacationDays}
                  onChange={(event) =>
                    updateRow(row.yearIndex, {
                      vacationDays: event.target.value,
                    })
                  }
                />
                {fieldErrors?.[`${prefix}.vacationDays`] ? (
                  <p className="mt-1 text-xs text-destructive">
                    {fieldErrors[`${prefix}.vacationDays`]}
                  </p>
                ) : null}
              </div>

              <div>
                <FieldLabel htmlFor={`${prefix}.personalDays`}>
                  Personal
                </FieldLabel>
                <Input
                  id={`${prefix}.personalDays`}
                  name={`${prefix}.personalDays`}
                  type="number"
                  min="0"
                  step="0.01"
                  className="mt-2 tabular-nums"
                  value={row.personalDays}
                  placeholder={personalSuggestion ?? undefined}
                  onChange={(event) =>
                    updateRow(row.yearIndex, {
                      personalDays: event.target.value,
                    })
                  }
                />
                {fieldErrors?.[`${prefix}.personalDays`] ? (
                  <p className="mt-1 text-xs text-destructive">
                    {fieldErrors[`${prefix}.personalDays`]}
                  </p>
                ) : personalSuggestion ? (
                  <FieldHint>
                    Suggestion {personalSuggestion} (not saved unless entered).
                  </FieldHint>
                ) : (
                  <FieldHint>
                    When set, personal slices vacation — not extra entitlement.
                  </FieldHint>
                )}
              </div>

              <div>
                <FieldLabel htmlFor={`${prefix}.additionalVacationDays`}>
                  Additional vacation
                </FieldLabel>
                <Input
                  id={`${prefix}.additionalVacationDays`}
                  name={`${prefix}.additionalVacationDays`}
                  type="number"
                  min="0"
                  step="0.01"
                  className="mt-2 tabular-nums"
                  value={row.additionalVacationDays}
                  placeholder={
                    additionalSuggestion != null
                      ? String(additionalSuggestion)
                      : undefined
                  }
                  onChange={(event) =>
                    updateRow(row.yearIndex, {
                      additionalVacationDays: event.target.value,
                    })
                  }
                />
                {fieldErrors?.[`${prefix}.additionalVacationDays`] ? (
                  <p className="mt-1 text-xs text-destructive">
                    {fieldErrors[`${prefix}.additionalVacationDays`]}
                  </p>
                ) : additionalSuggestion != null ? (
                  <FieldHint>
                    Milestone suggestion {additionalSuggestion} (not saved
                    unless entered).
                  </FieldHint>
                ) : null}
              </div>

              <div>
                <FieldLabel htmlFor={`${prefix}.sickDays`}>Sick</FieldLabel>
                <Input
                  id={`${prefix}.sickDays`}
                  name={`${prefix}.sickDays`}
                  type="number"
                  min="0"
                  step="0.01"
                  className="mt-2 tabular-nums"
                  value={row.sickDays}
                  onChange={(event) =>
                    updateRow(row.yearIndex, {
                      sickDays: event.target.value,
                    })
                  }
                />
                {fieldErrors?.[`${prefix}.sickDays`] ? (
                  <p className="mt-1 text-xs text-destructive">
                    {fieldErrors[`${prefix}.sickDays`]}
                  </p>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}