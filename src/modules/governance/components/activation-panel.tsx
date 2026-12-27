"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalmCard } from "@/src/components/record/detail";
import { compareAppraisalsNow, compareRoutesNow, prepareAppraisalWorkflow, prepareWorkflows, switchAppraisalEngine, switchLeaveEngine } from "@/src/modules/governance/actions/activation";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { Verdict } from "@/src/modules/governance/lib/activation";
import type { Comparison } from "@/src/modules/governance/services/activation";

const TEXT: Record<Exclude<Verdict, "SAME">, string> = { BLOCKED: "Nobody can sign", DIFFERENT: "Different officers", COVER: "Away today, covered differently", ONE_SIGNATURE: "Signs once instead of twice", NO_ROUTE_EITHER: "No route in either" };
const ORDER: Verdict[] = ["BLOCKED", "DIFFERENT", "NO_ROUTE_EITHER", "ONE_SIGNATURE", "COVER"];

type To = "GOVERNANCE" | "EARLIER";
const ABOUT = {
  leave: {
    name: "leave", title: "Leave uses these workflows", move: "Move leave to these workflows", make: "1. Make workflows from today's leave routes", fresh: "New requests", rest: "Signatures, balances and history stay as they are.",
    prepare: prepareWorkflows, compare: compareRoutesNow, change: (to: To, acceptDifferences: boolean, reason: string) => switchLeaveEngine({ to: to === "EARLIER" ? "AUTHORITATIVE" : to, acceptDifferences, reason }),
  },
  appraisals: {
    name: "appraisals", title: "Appraisals use these workflows", move: "Move appraisals to these workflows", make: "1. Make a workflow from today's appraisal route", fresh: "New rounds", rest: "Ratings, signatures and history stay as they are.",
    prepare: prepareAppraisalWorkflow, compare: compareAppraisalsNow, change: (to: To, acceptDifferences: boolean, reason: string) => switchAppraisalEngine({ to, acceptDifferences, reason }),
  },
} as const;

/** The three steps to move leave, or appraisals, onto these workflows, and the way back. */
export function ActivationPanel({ about = "leave", live, prepared, open }: { about?: keyof typeof ABOUT; live: boolean; prepared: boolean; open: { earlier: number; governed: number } }) {
  const change = useChange();
  const a = ABOUT[about];
  const id = `switch-reason-${about}`;
  const [result, setResult] = useState<Comparison | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [accept, setAccept] = useState(false);
  const [reason, setReason] = useState("");
  const compare = () => { setBusy(true); setProblem(null); setAccept(false); a.compare().then((r) => { if (r.ok) setResult(r.comparison); else setProblem(r.message); }, () => setProblem("The routes could not be compared. Try again.")).finally(() => setBusy(false)); };
  const blocked = result?.counts.BLOCKED ?? 0, different = result?.counts.DIFFERENT ?? 0;
  const why = <div><label htmlFor={id} className="block font-medium">Reason</label><Input id={id} className="mt-1.5 max-w-md" value={reason} onChange={(e) => setReason(e.target.value)} /></div>;
  return (
    <CalmCard title={live ? a.title : a.move}>
      <div className="space-y-5 text-sm" data-testid={about === "leave" ? "activation" : `activation-${about}`}>
        {change.error || problem ? <p role="alert" className="text-destructive">{change.error ?? problem}</p> : null}
        <p className="text-muted-foreground">Open now: {open.earlier} on the earlier process, {open.governed} on this one. Each {about === "leave" ? "request" : "appraisal"} finishes where it started.</p>
        {live ? (
          <div className="space-y-3">
            <p>You can go back at any time. {a.fresh} then use the earlier process. {a.rest}</p>
            {why}
            <Button type="button" variant="outline" disabled={change.pending || reason.trim().length < 5} onClick={() => change.run(() => a.change("EARLIER", false, reason), () => setReason(""))}>Go back to the earlier process</Button>
          </div>
        ) : (
          <ol className="space-y-5">
            <li className="space-y-2"><h3 className="font-medium">{a.make}</h3>{prepared ? <p className="text-muted-foreground">Done. Change them in Workflow Studio.</p> : <><p className="text-muted-foreground">Nothing that exists is changed, and nothing is switched on.</p><Button type="button" size="sm" disabled={change.pending} onClick={() => change.run(() => a.prepare())}>{change.pending ? "Making…" : "Make workflows"}</Button></>}</li>
            <li className="space-y-2">
              <h3 className="font-medium">2. Compare every person&apos;s route</h3>
              <Button type="button" size="sm" variant="outline" disabled={!prepared || busy} onClick={compare}>{busy ? "Comparing…" : result ? "Compare again" : "Compare"}</Button>
              {result ? (
                <div className="space-y-2" aria-live="polite">
                  <p>{result.counts.SAME} of {result.routes} routes are exactly the same.</p>
                  {result.rows.length ? <ul className="max-h-96 divide-y divide-border overflow-auto rounded-lg border border-border">{[...result.rows].sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict)).map((r) => <li key={`${r.employeeId}${r.request}`} className="space-y-0.5 px-3 py-2"><p className="flex flex-wrap items-center gap-2"><span className="font-medium">{r.employee}</span><span className="text-muted-foreground">{r.request}</span><Badge variant={r.verdict === "BLOCKED" ? "destructive" : r.verdict === "DIFFERENT" ? "warning" : "secondary"}>{r.verdict === "SAME" ? "Same" : TEXT[r.verdict]}</Badge></p><p className="text-muted-foreground">Today: {r.today}</p><p>New: {r.next}</p></li>)}</ul> : null}
                </div>
              ) : null}
            </li>
            <li className="space-y-3">
              <h3 className="font-medium">3. Switch on</h3>
              {blocked ? <p className="text-destructive">Fix the routes where nobody can sign first.</p> : null}
              {different ? <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={accept} onChange={(e) => setAccept(e.target.checked)} />I have read the {different} {different === 1 ? "route" : "routes"} that change, and this is what we want</label> : null}
              {why}
              <Button type="button" disabled={!result || blocked > 0 || (different > 0 && !accept) || reason.trim().length < 5 || change.pending} onClick={() => change.run(() => a.change("GOVERNANCE", accept, reason), () => { setReason(""); setResult(null); })}>{change.pending ? "Checking…" : "Use for new leave requests"}</Button>
            </li>
          </ol>
        )}
      </div>
    </CalmCard>
  );
}
