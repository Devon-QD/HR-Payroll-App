"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import { applyEmploymentProfileDays, type EmploymentProfileState } from "@/src/modules/hr/actions/manage-employment-profiles";
import { PROFILE_LIMITS } from "@/src/modules/hr/lib/employment-profile";
import { daysInWords } from "@/src/modules/hr/lib/profile-amount";
import type { ProfileBalanceRow, ProfileBalanceState } from "@/src/modules/hr/services/profile-balances";

const idle: EmploymentProfileState = { status: "idle", message: "" };

const WHY: Record<Exclude<ProfileBalanceState, "CHANGE">, string> = {
  SAME: "Already the same.",
  CONTRACT: "Their contract sets its own days, and those stay. Change them on the contract.",
  ACCRUES: "Builds up through the year. The profile's days start with their next leave year.",
  OVERDRAWN: "They have already used or booked more than this. Change it by hand if it is right.",
  NONE: "None of the amounts fits. The leave type's own rule is used.",
  DATES: "This balance has its own dates. Change it by hand.",
};

function Line({ row }: { row: ProfileBalanceRow }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="font-medium">{row.employeeName}</span> · {row.leaveName}{" "}
      <span className="text-muted-foreground">
        {formatDisplayDate(row.cycleStart)} to {formatDisplayDate(row.cycleEnd)}
      </span>
      <span className="block text-muted-foreground">
        {row.state === "CHANGE" || row.state === "OVERDRAWN" ? (
          <>
            {row.from == null ? "No balance yet" : daysInWords(row.from)} → <span className="font-medium text-foreground">{daysInWords(row.to!)}</span>. {daysInWords(row.left!)} left after.
          </>
        ) : row.from != null ? (
          `${daysInWords(row.from)} now.`
        ) : null}{" "}
        {row.state === "CHANGE" ? null : WHY[row.state]}
      </span>
    </span>
  );
}

/**
 * What the profile's days would make of current balances. As a preview it only
 * shows; with a profile id, HR ticks the ones to change. Nothing is ticked to
 * begin with.
 */
export function ProfileBalanceChanges({ rows, profileId, title, intro }: { rows: ProfileBalanceRow[]; profileId?: string; title: string; intro: string }) {
  const router = useRouter();
  const [confirm, dialog] = useConfirm();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [reason, setReason] = useState("");
  const [apply, busy] = useToastAction(applyEmploymentProfileDays, idle, () => {
    setChosen(new Set());
    setReason("");
    router.refresh();
  });
  const changes = rows.filter((row) => row.state === "CHANGE");
  const others = rows.filter((row) => row.state !== "CHANGE");
  const picked = changes.filter((row) => chosen.has(row.key));

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-testid={profileId ? "profile-balance-apply" : "profile-balance-preview"}>
      <div>
        <h2 className="text-base font-semibold text-heading">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{intro}</p>
      </div>
      {changes.length === 0 ? <p className="text-sm">No current balance would change.</p> : null}
      {changes.length > 0 ? (
        <ul className="divide-y divide-border text-sm">
          {changes.map((row) => (
            <li key={row.key} className="py-2">
              {profileId ? (
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4"
                    checked={chosen.has(row.key)}
                    disabled={busy}
                    onChange={(event) => {
                      const next = new Set(chosen);
                      if (event.target.checked) next.add(row.key);
                      else next.delete(row.key);
                      setChosen(next);
                    }}
                  />
                  <Line row={row} />
                </label>
              ) : (
                <Line row={row} />
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {others.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {others.length} {others.length === 1 ? "balance stays" : "balances stay"} as {others.length === 1 ? "it is" : "they are"}
          </summary>
          <ul className="mt-2 divide-y divide-border">
            {others.map((row) => (
              <li key={row.key} className="py-2">
                <Line row={row} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {profileId && changes.length > 0 ? (
        <form
          className="flex flex-wrap items-end gap-3 border-t border-border pt-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!(await confirm({ title: `Change ${picked.length} ${picked.length === 1 ? "balance" : "balances"}?`, description: "Days taken, booked, carried over or adjusted stay as they are. Each change is written in the balance's history.", confirmLabel: "Change" }))) return;
            const data = new FormData();
            data.set("profileId", profileId);
            data.set("reason", reason);
            data.set("chosen", JSON.stringify(picked.map(({ key, employeeId, from, to }) => ({ key, employeeId, from, to }))));
            apply(data);
          }}
        >
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setChosen(picked.length === changes.length ? new Set() : new Set(changes.map((row) => row.key)))}>
            {picked.length === changes.length ? "Untick all" : "Tick all"}
          </Button>
          <label className="grid min-w-56 flex-1 gap-1.5 text-sm">
            <span className="font-medium">Reason</span>
            <Input value={reason} onChange={(event) => setReason(event.target.value)} minLength={5} maxLength={PROFILE_LIMITS.reason} placeholder="Signed contract, letter or decision" disabled={busy} required />
          </label>
          <Button type="submit" size="sm" disabled={busy || picked.length === 0}>
            {picked.length > 1 ? `Change ${picked.length} balances` : "Change balance"}
          </Button>
        </form>
      ) : null}
      {dialog}
    </section>
  );
}
