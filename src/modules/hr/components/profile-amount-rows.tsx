"use client";

import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProfileJobClass } from "@/src/modules/hr/data/get-employment-profiles";
import { POLICY_SOURCE_LIMITS, POLICY_SOURCE_STATUS_LABELS, type CitedSource } from "@/src/modules/hr/lib/policy-source";
import type { ProfileAmount } from "@/src/modules/hr/lib/profile-amount";

/** One amount as typed. */
export type AmountDraft = {
  key: string;
  leaveTypeId: string;
  days: string;
  serviceFrom: string;
  serviceTo: string;
  salaryFrom: string;
  salaryTo: string;
  jobClassificationId: string;
  prorate: boolean;
  sourceId: string;
  sourceClause: string;
};

const words = (value: number | null) => (value == null ? "" : String(value));

export function toAmountDraft(row: ProfileAmount): AmountDraft {
  return {
    key: row.id,
    leaveTypeId: row.leaveTypeId,
    days: words(row.daysPerYear),
    serviceFrom: row.minimumServiceMonths > 0 ? String(row.minimumServiceMonths) : "",
    serviceTo: words(row.maximumServiceMonths),
    salaryFrom: words(row.minimumSalary),
    salaryTo: words(row.maximumSalary),
    jobClassificationId: row.jobClassificationId ?? "",
    prorate: row.prorateFirstYear,
    sourceId: row.sourceId ?? "",
    sourceClause: row.sourceClause ?? "",
  };
}

let made = 0;
export function emptyAmount(leaveTypeId: string): AmountDraft {
  made += 1;
  return { key: `new-${made}`, leaveTypeId, days: "", serviceFrom: "", serviceTo: "", salaryFrom: "", salaryTo: "", jobClassificationId: "", prorate: true, sourceId: "", sourceClause: "" };
}

/** Empty days are not zero: they read as not a number, and the check says so. */
export function readAmountDraft(row: AmountDraft): ProfileAmount {
  const orNull = (value: string) => (value.trim() === "" ? null : Number(value));
  return {
    id: row.key,
    leaveTypeId: row.leaveTypeId,
    daysPerYear: row.days.trim() === "" ? NaN : Number(row.days),
    minimumServiceMonths: orNull(row.serviceFrom) ?? 0,
    maximumServiceMonths: orNull(row.serviceTo),
    minimumSalary: orNull(row.salaryFrom),
    maximumSalary: orNull(row.salaryTo),
    jobClassificationId: row.jobClassificationId || null,
    prorateFirstYear: row.prorate,
    prorateFinalYear: row.prorate,
    sourceId: row.sourceId || null,
    sourceClause: row.sourceId ? row.sourceClause || null : null,
  };
}

/** Days a year of one leave type, and who each amount is for. */
export function ProfileAmountRows({
  leaveName,
  leaveTypeId,
  amounts,
  jobClasses,
  sources,
  disabled,
  onAdd,
  onChange,
  onRemove,
}: {
  leaveName: string;
  leaveTypeId: string;
  amounts: readonly AmountDraft[];
  jobClasses: readonly ProfileJobClass[];
  sources: readonly CitedSource[];
  disabled: boolean;
  onAdd: () => void;
  onChange: (key: string, values: Partial<AmountDraft>) => void;
  onRemove: (key: string) => void;
}) {
  const rows = amounts.filter((row) => row.leaveTypeId === leaveTypeId);
  const box = (row: AmountDraft, field: "days" | "serviceFrom" | "serviceTo" | "salaryFrom" | "salaryTo", label: string, step: string, width: string, required = false) => (
    <label className="grid gap-1 text-xs text-muted-foreground">
      {label}
      <Input
        type="number"
        min="0"
        step={step}
        inputMode="decimal"
        className={width}
        aria-label={`${leaveName}: ${label.toLowerCase()}`}
        value={row[field]}
        required={required}
        disabled={disabled}
        onChange={(event) => onChange(row.key, { [field]: event.target.value })}
      />
    </label>
  );
  return (
    <div className="space-y-2 md:col-span-4 md:pl-6" data-testid="profile-amounts">
      {rows.length === 0 ? <p className="text-xs text-muted-foreground">Days a year come from the leave type&apos;s own rules.</p> : null}
      {rows.map((row) => (
        <div key={row.key} className="flex flex-wrap items-end gap-2 rounded-lg bg-muted/40 p-3">
          {box(row, "days", "Days a year", "0.01", "w-24", true)}
          {box(row, "serviceFrom", "Service from (months)", "1", "w-32")}
          {box(row, "serviceTo", "Service to (months)", "1", "w-32")}
          {box(row, "salaryFrom", "Monthly salary from", "0.01", "w-32")}
          {box(row, "salaryTo", "Monthly salary to", "0.01", "w-32")}
          {jobClasses.length > 0 ? (
            <label className="grid gap-1 text-xs text-muted-foreground">
              Job class
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
                aria-label={`${leaveName}: job class`}
                value={row.jobClassificationId}
                disabled={disabled}
                onChange={(event) => onChange(row.key, { jobClassificationId: event.target.value })}
              >
                <option value="">Any</option>
                {jobClasses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="flex h-9 items-center gap-2 text-xs">
            <input type="checkbox" className="size-4" checked={row.prorate} disabled={disabled} onChange={(event) => onChange(row.key, { prorate: event.target.checked })} />
            Less for part of a year
          </label>
          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove this amount for ${leaveName}`} disabled={disabled} onClick={() => onRemove(row.key)}>
            <X />
          </Button>
          {sources.length > 0 ? (
            <div className="flex w-full flex-wrap gap-2">
              <label className="grid min-w-0 max-w-full gap-1 text-xs text-muted-foreground">
                Where the number comes from
                <select
                  className="h-9 w-80 max-w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                  aria-label={`${leaveName}: where the number comes from`}
                  value={row.sourceId}
                  disabled={disabled}
                  onChange={(event) => onChange(row.key, { sourceId: event.target.value })}
                >
                  <option value="">Not said</option>
                  {sources
                    .filter((item) => !item.isArchived || item.id === row.sourceId)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                        {item.status === "VERIFIED" ? "" : ` (${POLICY_SOURCE_STATUS_LABELS[item.status].toLowerCase()})`}
                      </option>
                    ))}
                </select>
              </label>
              {row.sourceId ? (
                <label className="grid min-w-0 flex-1 gap-1 text-xs text-muted-foreground">
                  Clause or page (optional)
                  <Input className="min-w-40" maxLength={POLICY_SOURCE_LIMITS.clause} aria-label={`${leaveName}: clause or page`} value={row.sourceClause} disabled={disabled} onChange={(event) => onChange(row.key, { sourceClause: event.target.value })} />
                </label>
              ) : null}
            </div>
          ) : null}
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onAdd} aria-label={`Set days a year for ${leaveName}`}>
        <Plus />
        {rows.length === 0 ? "Set days a year" : "Add another amount"}
      </Button>
      {rows.length > 0 ? <p className="text-xs text-muted-foreground">Leave a box empty for no limit. Limits include the number typed. If none of these fits someone, the leave type&apos;s own rule is used.</p> : null}
    </div>
  );
}
