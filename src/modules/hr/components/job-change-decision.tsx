"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useChange } from "@/src/modules/governance/components/use-change";
import { answerJobChange, endExtraPositionEarly, withdrawJobChange } from "@/src/modules/hr/actions/manage-job-change";

type Mode = "approve" | "decline" | "cancel" | "end" | null;
const ASK = { approve: "Note (if any)", decline: "Why is it declined?", cancel: "Why is it cancelled?", end: "Why does it end early?" } as const;
const DO = { approve: "Approve", decline: "Decline", cancel: "Cancel the change", end: "End it" } as const;

export function JobChangeDecision({ id, seen, canDecide, canCancel, canEnd, alone, from, to }: { id: string; seen: string; canDecide: boolean; canCancel: boolean; canEnd: boolean; alone: boolean; from: string; to: string | null }) {
  const change = useChange();
  const [mode, setMode] = useState<Mode>(null);
  const [note, setNote] = useState("");
  const [lastDay, setLastDay] = useState("");
  const close = () => { setMode(null); setNote(""); change.clear(); };
  if (!canDecide && !canCancel && !canEnd) return null;
  const send = () => change.run(
    () => mode === "cancel" ? withdrawJobChange({ id, reason: note }) : mode === "end" ? endExtraPositionEarly({ id, lastDay, reason: note }) : answerJobChange({ id, approve: mode === "approve", note, seen }),
    close,
  );
  return (
    <div className="space-y-3 border-t border-border pt-4 text-sm">
      {alone ? <p className="text-muted-foreground">Nobody else may approve job changes here, so you can do it yourself. The record will say so.</p> : null}
      {mode ? (
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); send(); }}>
          {mode === "end" ? <label className="block space-y-1"><span className="block font-medium">Last day</span><Input type="date" name="lastDay" required className="w-48" min={from} max={to ?? undefined} value={lastDay} onChange={(e) => setLastDay(e.target.value)} /></label> : null}
          <label className="block space-y-1"><span className="block font-medium">{ASK[mode]}</span><Input name="note" autoFocus maxLength={1000} required={mode !== "approve"} minLength={mode === "approve" ? undefined : 5} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={change.pending}>{change.pending ? "Saving…" : DO[mode]}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={close}>Back</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canDecide ? <><Button size="sm" onClick={() => setMode("approve")}>Approve</Button><Button size="sm" variant="outline" onClick={() => setMode("decline")}>Decline</Button></> : null}
          {canCancel ? <Button size="sm" variant={canDecide ? "ghost" : "outline"} onClick={() => setMode("cancel")}>Cancel the change</Button> : null}
          {canEnd ? <Button size="sm" variant="outline" onClick={() => setMode("end")}>End it early</Button> : null}
        </div>
      )}
      {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
    </div>
  );
}
