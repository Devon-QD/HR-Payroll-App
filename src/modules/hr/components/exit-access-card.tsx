"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { useChange } from "@/src/modules/governance/components/use-change";
import { setLoginClosingDay, shareExit } from "@/src/modules/hr/actions/manage-exit";
import type { ExitView } from "@/src/modules/hr/data/get-exit-view";

/** When their login closes. It never waits for the rest of the exit. */
export function ExitAccessCard({ view }: { view: ExitView }) {
  const { login } = view;
  const change = useChange();
  const share = useChange();
  // Follows the click at once; the saved value takes over when it arrives.
  const [ticked, setTicked] = useState<{ on: boolean; saved: boolean } | null>(null);
  const shown = ticked && ticked.saved === view.shared && !share.error ? ticked.on : view.shared;
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState<"LAST_DAY" | "DAY" | "BY_HAND">(login.endsOn ? (login.followsLastDay ? "LAST_DAY" : "DAY") : view.lastWorkingDate ? "LAST_DAY" : "BY_HAND");
  const [day, setDay] = useState(login.endsOn ?? "");
  const status = !login.exists ? "No login" : !login.active ? "Closed" : login.endsOn ? `Closes after ${formatDisplayDate(login.endsOn)}` : "No closing day set";
  return (
    <CalmCard id="login" className="scroll-mt-24" icon={KeyRound} title="Login" meta={<span className="text-sm text-muted-foreground" data-testid="exit-login">{status}</span>}>
      <div className="space-y-3 text-sm">
        {login.problem && login.active ? <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-destructive">It was not closed on the day: {login.problem}</p> : null}
        <p className="text-muted-foreground">
          {!login.exists ? "They have never had a login."
            : !login.active ? `${login.closedAt ? `Closed on ${formatDisplayDate(login.closedAt)}. ` : ""}If they need it again, an administrator opens it under Access.`
            : login.overdue && !login.problem ? "That day has passed. It closes within 15 minutes."
            : login.endsOn ? `${login.followsLastDay ? "It follows their last working day. " : ""}It closes by itself at the end of that day, even if equipment or other tasks are outstanding.`
            : "It stays open until somebody closes it, unless you set a day."}
        </p>
        {login.active ? <WhoDidWhat steps={login.steps} /> : null}
        {login.active && !view.ownCase ? (
          editing ? (
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1"><span className="block text-xs text-muted-foreground">When it closes</span>
                <select value={when} onChange={(e) => setWhen(e.target.value as typeof when)} className="flex h-9 rounded-lg border border-input bg-card px-3 text-sm">
                  <option value="LAST_DAY" disabled={!view.lastWorkingDate}>After their last working day</option>
                  <option value="DAY">After another day</option>
                  <option value="BY_HAND">When somebody closes it</option>
                </select>
              </label>
              {when === "DAY" ? <label className="space-y-1"><span className="block text-xs text-muted-foreground">Last day it works</span><Input type="date" className="h-9 w-40" min={todayIsoDate()} value={day} onChange={(e) => setDay(e.target.value)} /></label> : null}
              <Button type="button" size="sm" disabled={change.pending || (when === "DAY" && !day)} onClick={() => change.run(() => setLoginClosingDay(view.caseId, when === "DAY" ? { when, day } : { when }), () => setEditing(false))}>{change.pending ? "Saving…" : "Save"}</Button>
              <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => { change.clear(); setEditing(false); }}>Cancel</Button>
            </div>
          ) : <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>{login.endsOn ? "Change" : "Set the day it closes"}</Button>
        ) : null}
        {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
        {login.active ? (
          <label className="flex items-start gap-2 border-t border-border pt-3">
            <input type="checkbox" className="mt-0.5 size-4" checked={shown} disabled={share.pending} onChange={(e) => { const on = e.target.checked; setTicked({ on, saved: view.shared }); share.run(() => shareExit(view.caseId, on)); }} />
            <span>Show them their own part on Me<span className="block text-xs text-muted-foreground">Their last day, when their login closes and what to bring back. Never the reason.</span></span>
          </label>
        ) : null}
        {share.error ? <p role="alert" className="text-destructive">{share.error}</p> : null}
      </div>
    </CalmCard>
  );
}
