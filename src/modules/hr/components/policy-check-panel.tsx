"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToastAction } from "@/src/lib/use-toast-action";
import { decidePolicyVersionCheck, sendPolicyVersionForCheck, type PolicyCheckState } from "@/src/modules/hr/actions/manage-policy-checks";
import type { PolicyCheckView } from "@/src/modules/hr/data/get-policy-check";

const idle: PolicyCheckState = { status: "idle", message: "" };

/** A draft's second check: send it, or decide on it. Shown only when Leave rules asks for one. */
export function PolicyCheckPanel({ check }: { check: PolicyCheckView }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const after = () => {
    setNote("");
    router.refresh();
  };
  const [send, sending] = useToastAction(sendPolicyVersionForCheck, idle, after);
  const [decide, deciding] = useToastAction(decidePolicyVersionCheck, idle, after);
  const busy = sending || deciding;
  const form = (decision?: string) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ kind: check.kind, versionId: check.versionId, note, ...(decision ? { decision } : {}) })) data.set(key, value);
    return data;
  };
  const waiting = check.state === "WAITING";
  const deciding_ = waiting && check.mayDecide;
  const asks = check.state === "NONE" || check.state === "CHANGED" || check.state === "SENT_BACK";
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5 text-sm" data-testid="policy-check" data-state={check.state}>
      <h2 className="text-[0.9375rem] font-semibold text-heading">Second check</h2>
      <p>
        {check.state === "NONE" ? "Someone else has to check this draft before it can be activated." : null}
        {check.state === "CHANGED" ? "The draft changed after it was sent, so it has to be checked again." : null}
        {waiting ? `Sent by ${check.requestedByName ?? "someone"}. ${check.mayDecide ? "Read the draft below, then decide." : "Waiting for someone who had no part in it."}` : null}
        {check.state === "APPROVED" ? `Checked by ${check.decidedByName ?? "someone"}. It can be activated. A change to the draft needs a new check.` : null}
        {check.state === "SENT_BACK" ? `Sent back by ${check.decidedByName ?? "someone"}: ${check.decisionNote ?? ""}` : null}
      </p>
      {waiting && check.requestNote ? <p className="text-muted-foreground">Note: {check.requestNote}</p> : null}
      {asks || deciding_ ? (
        <>
          <label className="grid max-w-xl gap-1.5">
            <span className="font-medium">{deciding_ ? "Note (needed to send it back)" : "Note for whoever checks it (optional)"}</span>
            <Textarea rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} />
          </label>
          <div className="flex flex-wrap gap-2">
            {deciding_ ? (
              <>
                <Button type="button" size="sm" disabled={busy} onClick={() => decide(form("APPROVE"))}>Approve</Button>
                <Button type="button" size="sm" variant="outline" disabled={busy || note.trim().length < 5} onClick={() => decide(form("SEND_BACK"))}>Send back</Button>
              </>
            ) : (
              <Button type="button" size="sm" disabled={busy} onClick={() => send(form())}>Send to be checked</Button>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
