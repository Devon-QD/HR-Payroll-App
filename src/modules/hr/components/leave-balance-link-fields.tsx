"use client";

import { useState } from "react";

import { LEAVE_BALANCE_LINK_LABELS, LEAVE_BALANCE_LINKS, type LeaveBalanceLink } from "@/src/modules/hr/lib/leave-balance-link";

export type LinkableLeaveOption = { id: string; name: string };

/** Leave type settings: whether its days come from another leave. Personal leave has its own rule. */
export function LeaveBalanceLinkFields({ link, linkedLeaveTypeId, options, isPersonal, error }: { link: LeaveBalanceLink | null; linkedLeaveTypeId: string | null; options: LinkableLeaveOption[]; isPersonal: boolean; error?: string }) {
  const [mode, setMode] = useState<LeaveBalanceLink | "">(link ?? "");
  if (isPersonal) {
    return (
      <div className="border-b border-border py-6">
        <p className="text-sm font-medium">Days from another leave</p>
        <p className="mt-1 text-xs text-muted-foreground">Settings → Leave rules decides whether personal leave comes out of vacation leave.</p>
      </div>
    );
  }
  return (
    <fieldset className="space-y-2 border-b border-border py-6" data-testid="leave-balance-link">
      <legend className="text-sm font-medium">Days from another leave</legend>
      {(["", ...LEAVE_BALANCE_LINKS] as const).map((value) => (
        <label key={value || "none"} className="flex items-start gap-2 text-sm">
          <input type="radio" name="balanceLink" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-0.5" />
          {value ? LEAVE_BALANCE_LINK_LABELS[value] : "No: this leave stands on its own"}
        </label>
      ))}
      {mode ? (
        <div className="space-y-1 pt-2">
          <label htmlFor="linkedLeaveTypeId" className="text-sm font-medium">The other leave</label>
          <select id="linkedLeaveTypeId" name="linkedLeaveTypeId" defaultValue={linkedLeaveTypeId ?? ""} aria-invalid={Boolean(error)} className="block h-9 w-full max-w-sm rounded-md border border-input bg-background px-3 text-sm">
            <option value="">Choose a leave type</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>{option.name}</option>
            ))}
          </select>
        </div>
      ) : null}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      <p className="text-xs text-muted-foreground">
        Applies to leave booked from now on. Requests already made keep the days they took. The other leave&apos;s waiting time does not hold these days back.
      </p>
    </fieldset>
  );
}
