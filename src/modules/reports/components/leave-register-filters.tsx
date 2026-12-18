"use client";

import { useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { ReportGenerateButton } from "@/src/modules/reports/components/report-layout";
import type {
  LeaveContractOption,
  LeaveRegisterFilters as Filters,
  LeaveRegisterMode,
  LeaveYearOption,
} from "@/src/modules/reports/data/get-leave-register-report";
import type { ReportLeaveType } from "@/src/modules/reports/lib/leave-report-math";

const SELECT = "h-9 rounded-md border border-input bg-transparent px-3 text-sm";

const MODES: { id: LeaveRegisterMode; label: string; hint: string }[] = [
  { id: "year", label: "Contract year", hint: "One leave year of the contract" },
  { id: "contract", label: "Since contract start", hint: "From the start of the contract" },
  { id: "range", label: "Dates", hint: "Any from and to dates" },
];

/**
 * Who, which period and which leave. Picking a person reloads at once so
 * their contract years can be offered; everything else waits for Generate.
 */
export function LeaveRegisterFilters({
  filters,
  employees,
  yearOptions,
  contracts,
  types,
}: {
  filters: Filters;
  employees: { id: string; label: string }[];
  yearOptions: LeaveYearOption[];
  contracts: LeaveContractOption[];
  types: ReportLeaveType[];
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [mode, setMode] = useState<LeaveRegisterMode>(filters.mode);
  const [checked, setChecked] = useState<Set<string>>(new Set(filters.typeIds));
  const hasEmployee = Boolean(filters.employeeId);

  return (
    <form
      ref={formRef}
      method="get"
      action="/reports/people/leave-register"
      className="space-y-4 rounded-xl border border-border bg-card p-4"
      data-testid="leave-register-filters"
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1.5 text-sm">
          <span className="text-muted-foreground">Employee</span>
          <select
            name="employee"
            defaultValue={filters.employeeId ?? ""}
            className={`${SELECT} min-w-[16rem]`}
            onChange={() => {
              // A new person: start from their current contract year.
              const form = formRef.current;
              if (!form) return;
              for (const name of ["mode", "year", "contract"]) {
                form.querySelectorAll<HTMLInputElement>(`[name="${name}"]`).forEach((el) => {
                  el.disabled = true;
                });
              }
              form.requestSubmit();
            }}
          >
            <option value="">Everyone</option>
            {employees.map((person) => (
              <option key={person.id} value={person.id}>
                {person.label}
              </option>
            ))}
          </select>
        </label>

        {hasEmployee ? (
          <fieldset className="grid gap-1.5 text-sm">
            <legend className="mb-1.5 text-muted-foreground">Period</legend>
            <div className="inline-flex rounded-md border border-input p-0.5" role="radiogroup">
              {MODES.map((option) => (
                <label
                  key={option.id}
                  title={option.hint}
                  className={`cursor-pointer rounded-[5px] px-3 py-1.5 text-sm transition-colors ${
                    mode === option.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-heading"
                  }`}
                >
                  <input
                    type="radio"
                    name="mode"
                    value={option.id}
                    checked={mode === option.id}
                    onChange={() => setMode(option.id)}
                    className="sr-only"
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <input type="hidden" name="mode" value="range" />
        )}

        {hasEmployee && mode === "year" ? (
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Contract year</span>
            {yearOptions.length === 0 ? (
              <span className="h-9 py-2 text-muted-foreground">No contract on file</span>
            ) : (
              <select name="year" defaultValue={filters.year ?? ""} className={`${SELECT} min-w-[18rem]`}>
                {yearOptions.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                    {option.isCurrent ? " (now)" : ""}
                  </option>
                ))}
              </select>
            )}
          </label>
        ) : null}

        {hasEmployee && mode === "contract" ? (
          <label className="grid gap-1.5 text-sm">
            <span className="text-muted-foreground">Contract</span>
            {contracts.length === 0 ? (
              <span className="h-9 py-2 text-muted-foreground">No contract on file</span>
            ) : (
              <select name="contract" defaultValue={filters.contractId ?? ""} className={`${SELECT} min-w-[18rem]`}>
                {contracts.map((contract) => (
                  <option key={contract.id} value={contract.id}>
                    {contract.label}
                  </option>
                ))}
              </select>
            )}
          </label>
        ) : null}

        {!hasEmployee || mode === "range" ? (
          <>
            <label className="grid gap-1.5 text-sm">
              <span className="text-muted-foreground">From</span>
              <Input type="date" name="dateFrom" defaultValue={filters.from} className="w-[11rem]" required />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-muted-foreground">To</span>
              <Input type="date" name="dateTo" defaultValue={filters.to} className="w-[11rem]" required />
            </label>
          </>
        ) : null}

        <label className="grid gap-1.5 text-sm">
          <span className="text-muted-foreground">Status</span>
          <select name="status" defaultValue={filters.status} className={SELECT}>
            <option value="approved">Approved and recorded</option>
            <option value="all">Also waiting for approval</option>
          </select>
        </label>
      </div>

      <fieldset className="text-sm">
        <legend className="mb-1.5 text-muted-foreground">
          Leave type{" "}
          <span className="text-xs">{checked.size === 0 ? "· all types" : `· ${checked.size} chosen`}</span>
        </legend>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setChecked(new Set())}
            aria-pressed={checked.size === 0}
            className={`rounded-full border px-3 py-1 text-xs transition-colors ${
              checked.size === 0 ? "border-primary bg-primary/10 text-heading" : "border-border text-muted-foreground hover:text-heading"
            }`}
          >
            All
          </button>
          {types.map((type) => {
            const on = checked.has(type.id);
            return (
              <label
                key={type.id}
                className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
                  on ? "border-primary bg-primary/10 text-heading" : "border-border text-muted-foreground hover:text-heading"
                }`}
              >
                <input
                  type="checkbox"
                  name="type"
                  value={type.id}
                  checked={on}
                  onChange={() => {
                    const next = new Set(checked);
                    if (on) next.delete(type.id);
                    else next.add(type.id);
                    setChecked(next);
                  }}
                  className="sr-only"
                />
                <span
                  aria-hidden
                  className="inline-block size-2 rounded-full"
                  style={{ background: type.slot >= 0 ? `var(--viz-${type.slot + 1})` : "var(--muted-foreground)" }}
                />
                {type.name}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="flex items-center gap-3">
        <ReportGenerateButton />
        {!hasEmployee ? (
          <span className="text-xs text-muted-foreground">Pick a person to report on their contract years.</span>
        ) : null}
      </div>
    </form>
  );
}
