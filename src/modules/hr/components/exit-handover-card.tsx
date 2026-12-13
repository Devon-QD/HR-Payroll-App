"use client";

import Link from "next/link";
import { useState } from "react";
import { Split } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard, EmptyLine } from "@/src/components/record/detail";
import { FieldLabel } from "@/src/components/ui/field";
import { useChange } from "@/src/modules/governance/components/use-change";
import { handOver } from "@/src/modules/hr/actions/manage-exit";
import type { ExitView } from "@/src/modules/hr/data/get-exit-view";
import type { HandoverGroup } from "@/src/modules/hr/services/exit-handover";

const SHOWN = 5;

function Group({ group, view }: { group: HandoverGroup; view: ExitView }) {
  const change = useChange();
  const [moving, setMoving] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const rest = group.items.length - SHOWN;
  const id = `handover-${group.kind}`;
  const start = () => { change.clear(); setChosen(group.items.map((i) => i.id)); setTo(""); setReason(""); setMoving(true); };
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 text-sm" data-testid="handover-group" data-kind={group.kind}>
      <div className="min-w-0 flex-1 basis-56 space-y-0.5">
        <p className="font-medium">{group.label} <span className="font-normal text-muted-foreground">({group.count})</span></p>
        {group.items.length ? (
          <ul className="text-xs text-muted-foreground">
            {group.items.slice(0, SHOWN).map((i) => <li key={i.id}>{[i.label, i.detail].filter(Boolean).join(": ")}</li>)}
            {rest > 0 ? <li>and {rest} more</li> : null}
          </ul>
        ) : <p className="text-xs text-muted-foreground">You can&apos;t see these. Someone who manages them has to move them.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {group.canMove && !view.ownCase ? <Button type="button" size="sm" variant="outline" aria-label={`Move: ${group.label}`} onClick={start}>Move</Button> : null}
        {group.items.length ? <Button nativeButton={false} size="sm" variant="ghost" render={<Link href={group.href} />}>Open {group.link}</Button> : null}
      </div>
      <Dialog open={moving} onOpenChange={(value) => { if (!value && !change.pending) setMoving(false); }}>
        {moving ? (
          <DialogContent>
            <DialogHeader><DialogTitle>Move to someone else</DialogTitle><DialogDescription>{group.label}. It happens now, and what was done before stays in their name.</DialogDescription></DialogHeader>
            <fieldset className="max-h-56 space-y-1.5 overflow-y-auto text-sm">
              <legend className="sr-only">What to move</legend>
              {group.items.map((i) => (
                <label key={i.id} className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5 size-4" checked={chosen.includes(i.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, i.id] : chosen.filter((x) => x !== i.id))} />
                  <span>{i.label}{i.detail ? <span className="text-muted-foreground"> ({i.detail})</span> : null}</span>
                </label>
              ))}
            </fieldset>
            <div><FieldLabel htmlFor={`${id}-to`}>Who takes over</FieldLabel>
              <select id={`${id}-to`} className="mt-1.5 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose a person</option>{view.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            </div>
            <div><FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel><Textarea id={`${id}-reason`} className="mt-1.5" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
            {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={change.pending} onClick={() => setMoving(false)}>Cancel</Button>
              <Button type="button" disabled={change.pending || !to || chosen.length === 0 || reason.trim().length < 5} onClick={() => change.run(() => handOver({ employeeId: view.employeeId, kind: group.kind, itemIds: chosen, toUserId: to, reason }), () => setMoving(false))}>{change.pending ? "Moving…" : `Move ${chosen.length}`}</Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </li>
  );
}

/** What is still in their name, and what changes for other people when they go. */
export function ExitHandoverCard({ view }: { view: ExitView }) {
  const { handover } = view;
  const stuck = handover.routes.filter((r) => r.stuck).length;
  return (
    <CalmCard id="handover" className="scroll-mt-24" icon={Split} title="Hand over" meta={<span className="text-sm text-muted-foreground" data-testid="handover-left">{handover.total === 0 ? "Nothing left in their name" : `${handover.total} in their name`}</span>}>
      {handover.groups.length ? <ul className="divide-y divide-border">{handover.groups.map((g) => <Group key={g.kind} group={g} view={view} />)}</ul> : <EmptyLine>Nothing they approve or look after is still in their name.</EmptyLine>}
      {handover.reports.length ? (
        <p className="border-t border-border pt-3 text-sm text-muted-foreground" data-testid="handover-reports">
          {handover.reports.length} {handover.reports.length === 1 ? "person reports" : "people report"} to their position{handover.positionTitle ? ` (${handover.positionTitle})` : ""}: {handover.reports.slice(0, 8).map((r) => r.name).join(", ")}{handover.reports.length > 8 ? ` and ${handover.reports.length - 8} more` : ""}. They will report to whoever fills it. <Link href="/people/structure" className="underline underline-offset-2 hover:text-foreground">Open Organization</Link>
        </p>
      ) : null}
      {handover.routes.length ? (
        <details className="mt-3 border-t border-border pt-3 text-sm" data-testid="handover-routes">
          <summary className="cursor-pointer">{handover.routes.length} leave {handover.routes.length === 1 ? "route changes" : "routes change"} once they are gone{stuck ? <span className="font-medium text-destructive">, {stuck} with nobody to approve</span> : null}</summary>
          <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
            {handover.routes.slice(0, 100).map((r, i) => <li key={i}><span className="font-medium text-foreground">{r.employee}</span>, {r.request}: {r.before} → <span className={r.stuck ? "text-destructive" : undefined}>{r.after}</span></li>)}
          </ul>
        </details>
      ) : null}
    </CalmCard>
  );
}
