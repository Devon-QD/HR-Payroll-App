"use client";

import { useState } from "react";
import { CalendarClock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { changeLeaveDates, withdrawLeaveChange } from "@/src/modules/governance/actions/leave-change";
import { useChange } from "@/src/modules/governance/components/use-change";

/** Ask for other dates on leave that is already approved or recorded. */
export function ChangeDatesCard({ leaveRequestId, from, to, started }: { leaveRequestId: string; from: string; to: string; started: boolean }) {
  const change = useChange();
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const [reason, setReason] = useState("");
  return (
    <CalmCard icon={CalendarClock} title="Change the dates">
      <form className="space-y-3 text-sm" data-testid="change-dates" onSubmit={(e) => { e.preventDefault(); change.run(() => changeLeaveDates({ leaveRequestId, from: start, to: end, reason }), () => setReason("")); }}>
        <p className="text-muted-foreground">Make it longer, shorter or move it. The approved dates stay until the change is agreed.{started ? " It has started, so only the last day can change." : ""}</p>
        {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="change-from" className="font-medium">First day</label><Input id="change-from" type="date" required className="mt-1.5" value={start} disabled={started} onChange={(e) => setStart(e.target.value)} /></div>
          <div><label htmlFor="change-to" className="font-medium">Last day</label><Input id="change-to" type="date" required min={start} className="mt-1.5" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        </div>
        <div><label htmlFor="change-reason" className="font-medium">Reason</label><Textarea id="change-reason" rows={2} maxLength={1000} className="mt-1.5" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <Button type="submit" disabled={change.pending || reason.trim().length < 3 || (start === from && end === to)}>{change.pending ? "Sending…" : "Ask for these dates"}</Button>
      </form>
    </CalmCard>
  );
}

export function WithdrawChangeButton({ leaveRequestId }: { leaveRequestId: string }) {
  const change = useChange();
  return <div>{change.error ? <p role="alert" className="mb-2 text-sm text-destructive">{change.error}</p> : null}<Button type="button" size="sm" variant="outline" disabled={change.pending} onClick={() => change.run(() => withdrawLeaveChange(leaveRequestId))}>Withdraw this change</Button></div>;
}
