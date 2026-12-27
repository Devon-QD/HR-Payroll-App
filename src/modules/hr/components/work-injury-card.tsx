"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import { decideWorkInjury, type WorkInjuryState } from "@/src/modules/hr/actions/decide-work-injury";
import type { WorkInjuryView } from "@/src/modules/hr/data/work-injury";

const idle: WorkInjuryState = { status: "idle", message: "" };

/** On a sick request: what was said about work, and HR's answer. Never shown to the officers deciding. */
export function WorkInjuryCard({ report, statusLabel }: { report: WorkInjuryView; statusLabel: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [decide, busy] = useToastAction(decideWorkInjury, idle, () => {
    setNote("");
    router.refresh();
  });
  const send = (status: string) => {
    const data = new FormData();
    data.set("leaveRequestId", report.leaveRequestId);
    data.set("status", status);
    data.set("note", note);
    decide(data);
  };
  return (
    <section className="nx-calm-card space-y-3 text-sm" aria-labelledby="work-injury-heading" data-testid="work-injury-card">
      <h2 id="work-injury-heading" className="nx-calm-card-title">Possible work injury (private)</h2>
      <p>{statusLabel}{report.decidedByName ? ` · ${report.decidedByName}` : ""}{report.decidedAt ? ` · ${formatDisplayDate(report.decidedAt)}` : ""}</p>
      {report.details ? <p className="whitespace-pre-wrap">{report.details}</p> : null}
      {report.detailsHidden ? <p className="text-muted-foreground">The details are medical. You need the medical details permission to read them.</p> : null}
      {report.decisionNote ? <p><span className="text-muted-foreground">HR&apos;s note:</span> {report.decisionNote}</p> : null}
      <p className="text-xs text-muted-foreground">Only the employee, whoever sent the request for them, and HR see this.</p>
      {report.mayDecide ? (
        report.status === "REPORTED" ? (
          <div className="space-y-2">
            <label className="grid gap-1.5">
              <span className="font-medium">What this is based on (the employee sees it)</span>
              <Textarea rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={busy || note.trim().length < 5} onClick={() => send("CONFIRMED")}>Work related</Button>
              <Button type="button" size="sm" variant="outline" disabled={busy || note.trim().length < 5} onClick={() => send("NOT_WORK")}>Not work related</Button>
            </div>
            <p className="text-xs text-muted-foreground">This records the answer only. Pay and the kind of leave stay as they are.</p>
          </div>
        ) : (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => send("REPORTED")}>Decide again</Button>
        )
      ) : null}
    </section>
  );
}
