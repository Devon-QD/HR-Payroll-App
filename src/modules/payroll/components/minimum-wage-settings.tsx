"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { useChange } from "@/src/modules/governance/components/use-change";
import { deleteMinimumWageRate, saveMinimumWageRate } from "@/src/modules/payroll/actions/manage-minimum-wage";
import { DEFAULT_HOURS_PER_WEEK, type MinimumWageRate } from "@/src/modules/payroll/lib/minimum-wage";

/** Settings → Statutory rates → Minimum wage: a dated list, add and delete. */
export function MinimumWageSettings({ rates, saved, canManage }: { rates: MinimumWageRate[]; saved: boolean; canManage: boolean }) {
  const change = useChange();
  const [from, setFrom] = useState("");
  const [hourly, setHourly] = useState("");
  const [source, setSource] = useState("");
  const today = todayIsoDate();
  const inForce = [...rates].filter((rate) => rate.from <= today).at(-1)?.from ?? null;
  const [confirm, confirmDialog] = useConfirm();
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();
  async function removeRate(rate: MinimumWageRate) {
    const ok = await confirm({
      title: `Delete the minimum wage of ${rate.hourly.toFixed(2)} an hour from ${formatDisplayDate(rate.from)}?`,
      description: "Pay runs will check against the rate before it instead. This can't be undone.",
      confirmLabel: "Delete rate",
      tone: "destructive",
    });
    if (ok) change.run(() => deleteMinimumWageRate({ from: rate.from }));
  }

  return (
    <SettingsSectionChrome
      title="Minimum wage"
      description={`The national minimum wage per hour, by the date it applies. Pay runs check each salary against it at the contract's hours (${DEFAULT_HOURS_PER_WEEK} a week when the contract doesn't say). It never changes anyone's pay.`}
    >
      {!saved ? (
        <p className="mb-3 text-sm text-muted-foreground">
          These are the Trinidad and Tobago rates the app starts with. Saving any change keeps your own list from then on.
        </p>
      ) : null}
      <ul className="divide-y rounded-lg border" data-testid="minimum-wage-rates">
        {[...rates].reverse().map((rate) => (
          <li key={rate.from} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
            <span className="w-32 font-medium">{formatDisplayDate(rate.from)}</span>
            <span className="w-28 tabular-nums">{rate.hourly.toFixed(2)} an hour</span>
            <span className="min-w-0 flex-1 text-muted-foreground">
              {rate.source ?? ""}
              {rate.from === inForce ? <span className="ml-2 text-success">In force</span> : null}
            </span>
            {canManage && deletionAllowed ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Delete the rate from ${formatDisplayDate(rate.from)}`}
                disabled={change.pending}
                onClick={() => void removeRate(rate)}
              >
                <Trash2 />
              </Button>
            ) : null}
          </li>
        ))}
        {rates.length === 0 ? <li className="px-3 py-2 text-sm text-muted-foreground">No rates. Pay runs don&apos;t check the minimum wage.</li> : null}
      </ul>
      {canManage ? (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-[10rem_8rem_1fr_auto] sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            change.run(() => saveMinimumWageRate({ from, hourly, source }), () => {
              setFrom("");
              setHourly("");
              setSource("");
            });
          }}
        >
          <div className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor="mw-from">From</label>
            <Input id="mw-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} required />
          </div>
          <div className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor="mw-hourly">Per hour</label>
            <Input id="mw-hourly" inputMode="decimal" value={hourly} onChange={(event) => setHourly(event.target.value)} placeholder="e.g. 20.50" required />
          </div>
          <div className="grid gap-1.5">
            <label className="text-sm font-medium" htmlFor="mw-source">Source (optional)</label>
            <Input id="mw-source" value={source} onChange={(event) => setSource(event.target.value)} placeholder="e.g. Minimum Wages Order" />
          </div>
          <Button type="submit" disabled={change.pending}>
            Save rate
          </Button>
        </form>
      ) : null}
      {change.error ? <p role="alert" className="mt-2 text-sm text-destructive">{change.error}</p> : null}
      {confirmDialog}
    </SettingsSectionChrome>
  );
}
