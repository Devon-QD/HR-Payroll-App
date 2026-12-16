"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { FieldLabel } from "@/src/components/ui/field";
import { notifyInboxChanged } from "@/src/modules/communication/inbox/hooks/use-inbox-badge";
import { useChange } from "@/src/modules/governance/components/use-change";
import { answerOwnLifecycleTask, changeLifecycleTask } from "@/src/modules/hr/actions/manage-lifecycle-tasks";

/** How a task went, said by whoever has it, or by HR when checking it. */
export function OwnTaskActions({ kind, taskId, canFinish, canReport, canCheck, onDone }: { kind: LifecycleKind; taskId: string; canFinish: boolean; canReport: boolean; canCheck: boolean; /** After a save, e.g. to close Home's side panel. */ onDone?: () => void }) {
  const change = useChange();
  const [note, setNote] = useState("");
  if (!canFinish && !canReport && !canCheck) return null;
  const saved = () => { setNote(""); notifyInboxChanged(); onDone?.(); };
  const short = note.trim().length < 5;
  return (
    <div className="space-y-3">
      <div>
        <FieldLabel htmlFor={`note-${taskId}`}>{canCheck ? "What needs to be put right (to send it back)" : canFinish ? "Note (needed if you can't do it)" : "What is in the way"}</FieldLabel>
        <Textarea id={`note-${taskId}`} className="mt-1.5" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        {canCheck ? (
          <>
            <Button type="button" disabled={change.pending} onClick={() => change.run(() => changeLifecycleTask(kind, { do: "check", taskId, accept: true, note: "" }), saved)}>Confirm it is done</Button>
            <Button type="button" variant="outline" disabled={change.pending || short} onClick={() => change.run(() => changeLifecycleTask(kind, { do: "check", taskId, accept: false, note }), saved)}>Send back</Button>
          </>
        ) : null}
        {canFinish ? <Button type="button" disabled={change.pending} onClick={() => change.run(() => answerOwnLifecycleTask(kind, { do: "done", taskId, note }), saved)}>Mark done</Button> : null}
        {canReport ? <Button type="button" variant="outline" disabled={change.pending || short} onClick={() => change.run(() => answerOwnLifecycleTask(kind, { do: "blocked", taskId, note }), saved)}>I can&apos;t do this</Button> : null}
      </div>
      {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
    </div>
  );
}
