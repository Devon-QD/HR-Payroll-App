"use client";

import { useState } from "react";
import { Check, Undo2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { decideWorkflow, takeBackWorkflow } from "@/src/modules/governance/actions/workspace";
import { ImpactReport } from "@/src/modules/governance/components/impact-dialog";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { StudioData } from "@/src/modules/governance/data/studio";
import type { PublishImpact } from "@/src/modules/governance/services/impact";

/** Who a version would change, in the same words before publishing, while it is checked and afterwards. */
export function PublishEffect({ impact }: { impact: PublishImpact }) {
  return (
    <div className="space-y-2" data-testid="publish-effect">
      <p>{impact.uses.length === 0 ? "Nobody uses this workflow yet. Give it to a kind of request under Rules." : `Used for: ${impact.uses.join(", ")}.${impact.covered ? ` It handles leave for ${impact.covered} ${impact.covered === 1 ? "person" : "people"}.` : ""}`}</p>
      {impact.uses.length ? <ImpactReport impact={{ changes: impact.changes, people: impact.people, waiting: 0 }} /> : null}
      {impact.stranded?.length ? (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive-bg p-3 text-destructive">
          <p className="font-medium">{impact.refusal ? "This can't be published yet: nobody could sign for these people." : "Better than before, but nobody could sign for these people yet."}</p>
          <ul className="mt-1 list-disc pl-5">{impact.stranded.slice(0, 8).map((s) => <li key={`${s.employeeId}${s.requestType}`}>{s.employee}, {s.requestType}. {s.reason}</li>)}</ul>
          {impact.stranded.length > 8 ? <p className="mt-1">And {impact.stranded.length - 8} more.</p> : null}
        </div>
      ) : null}
      {impact.waiting ? <p>{impact.waiting} open {impact.waiting === 1 ? "request keeps" : "requests keep"} the version {impact.waiting === 1 ? "it" : "they"} started with.</p> : null}
    </div>
  );
}

/** The version waiting for a second person. */
export function ReviewPanel({ data, canTakeBack }: { data: StudioData; canTakeBack: boolean }) {
  const change = useChange();
  const [note, setNote] = useState("");
  const v = data.submitted;
  if (!v) {
    return data.declined ? (
      <p role="status" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">Declined by {data.declined.by ?? "a former user"}{data.declined.at ? `, ${formatDisplayDateTime(data.declined.at)}` : ""}: {data.declined.note}</p>
    ) : null;
  }
  const decide = (approve: boolean) => change.run(() => decideWorkflow({ templateId: data.template.id, versionId: v.id, approve, note, seen: v.seen }));
  return (
    <section aria-label="Waiting to be checked" className="space-y-3 rounded-xl border border-info/40 bg-card p-4 text-sm" data-testid="workflow-review">
      <h2 className="font-semibold text-heading">Version {v.version} is waiting to be checked</h2>
      <p className="text-muted-foreground">Nothing changes until it is approved. {v.from ? `It would take over on ${formatDisplayDate(v.from)}.` : "It would take over at once."}</p>
      {v.note ? <p><span className="font-medium">What changed: </span>{v.note}</p> : null}
      {v.impact ? <PublishEffect impact={v.impact} /> : null}
      <WhoDidWhat steps={v.did} waiting={["Not checked yet"]} />
      {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
      {v.canDecide ? (
        <div className="space-y-2">
          <label htmlFor="review-note" className="block font-medium">Note</label>
          <Textarea id="review-note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby="review-note-hint" />
          <p id="review-note-hint" className="text-xs text-muted-foreground">Needed if you decline it.</p>
        </div>
      ) : v.barred ? <p className="text-muted-foreground">{v.barred}</p> : null}
      <div className="flex flex-wrap gap-2">
        {v.canDecide ? <><Button type="button" disabled={change.pending} onClick={() => decide(true)}><Check />Approve</Button><Button type="button" variant="destructive" disabled={change.pending || note.trim().length < 5} onClick={() => decide(false)}><X />Decline</Button></> : null}
        {canTakeBack ? <Button type="button" variant="outline" disabled={change.pending} onClick={() => change.run(() => takeBackWorkflow(v.id))}><Undo2 />Take it back</Button> : null}
      </div>
    </section>
  );
}
