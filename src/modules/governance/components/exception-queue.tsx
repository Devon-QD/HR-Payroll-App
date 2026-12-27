"use client";

import Link from "next/link";
import { useState } from "react";
import { RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDisplayDateTime } from "@/src/lib/format";
import { recheckException } from "@/src/modules/governance/actions/exceptions";
import { AssignByHandForm } from "@/src/modules/governance/components/decision-forms";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { ExceptionKind, ExceptionRow } from "@/src/modules/governance/data/exceptions";

const KIND: Record<ExceptionKind, { label: string; variant: "destructive" | "warning" | "info"; about: string }> = {
  HELD: { label: "Nobody can sign", variant: "destructive", about: "Held until an officer is named or the route is corrected." },
  REVIEW: { label: "Check the officer", variant: "warning", about: "The organisation changed while these were waiting." },
  LATE: { label: "Late", variant: "info", about: "Past their time, with nobody else to ask." },
};

export function ExceptionQueue({ rows, people }: { rows: ExceptionRow[]; people: { id: string; name: string }[] }) {
  const change = useChange();
  const [show, setShow] = useState<ExceptionKind | "ALL">("ALL");
  if (!rows.length) return <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground" data-testid="exceptions-empty">Every request has somebody who can sign it.</p>;
  const kinds = (Object.keys(KIND) as ExceptionKind[]).filter((k) => rows.some((r) => r.kind === k));
  return (
    <div className="space-y-4">
      {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
      {kinds.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {(["ALL", ...kinds] as const).map((k) => <Button key={k} type="button" size="sm" variant={show === k ? "default" : "outline"} aria-pressed={show === k} onClick={() => setShow(k)}>{k === "ALL" ? `All ${rows.length}` : `${KIND[k].label} ${rows.filter((r) => r.kind === k).length}`}</Button>)}
        </div>
      ) : null}
      {kinds.filter((k) => show === "ALL" || show === k).map((kind) => (
        <section key={kind} className="space-y-2" aria-label={KIND[kind].label}>
          <div><h2 className="font-semibold text-heading">{KIND[kind].label}</h2><p className="text-sm text-muted-foreground">{KIND[kind].about}</p></div>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card" data-testid={`exceptions-${kind.toLowerCase()}`}>
            {rows.filter((r) => r.kind === kind).map((r) => (
              <li key={r.key} className="flex flex-col gap-3 p-4 text-sm sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-2"><Link href={r.href} className="font-medium text-primary underline-offset-4 hover:underline">{r.employeeName}</Link><Badge variant={KIND[kind].variant}>{r.stageName}</Badge></p>
                  <p>{r.label} · {r.detail}</p>
                  <p className="text-muted-foreground">{r.reason}</p>
                  <p className="text-xs text-muted-foreground">{r.officer ? `With ${r.officer} · ` : ""}Since {formatDisplayDateTime(r.since)}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {r.assignTaskId ? <AssignByHandForm taskId={r.assignTaskId} stageName={r.stageName} people={people} /> : <span className="text-xs text-muted-foreground">Only the employee can do this</span>}
                  <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => change.run(() => recheckException(r.instanceId))}><RefreshCw />Check again</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
