"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { addLinesToDraft } from "@/src/modules/governance/actions/change-sets";
import { changeReportingLine } from "@/src/modules/governance/actions/workspace";
import { ImpactDialog } from "@/src/modules/governance/components/impact-dialog";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { Workspace } from "@/src/modules/governance/data/workspace";
import { seatName } from "@/src/modules/governance/lib/change-set";

export const newDraftTitle = () => `Reporting changes, ${formatDisplayDate(todayIsoDate())}`;
export type DraftChoice = { id: string; title: string };

/** One position's line, reviewed first: change it now, or put it in a draft for later. */
export function LineChangeDialog({ workspace: w, positionId, managerId, drafts, onClose, onDone }: { workspace: Workspace; positionId: string; managerId: string | null; drafts: DraftChoice[]; onClose: () => void; onDone: () => void }) {
  const change = useChange();
  const [draft, setDraft] = useState(drafts[0]?.id ?? "");
  const seat = w.positions.find((p) => p.id === positionId);
  if (!seat) return null;
  const boss = w.positions.find((p) => p.id === managerId);
  const planned = w.planned.filter((p) => p.positionIds.includes(seat.id));
  const line = { positionId: seat.id, reportsToPositionId: managerId };
  return (
    <ImpactDialog
      title={`Change who ${seatName(seat)} reports to`}
      summary={`The position will report to ${boss ? seatName(boss) : "nobody"}.${seat.holderIds.length > 1 ? ` ${seat.holderIds.length} people hold it. Anyone with their own reporting line keeps it.` : ""}`}
      change={{ kind: "REPORTING", ...line }}
      pending={change.pending}
      error={change.error}
      hideConfirm={w.approveReportingChanges}
      confirmLabel="Change it now"
      onClose={onClose}
      onConfirm={() => change.run(() => changeReportingLine({ ...line, updatedAt: seat.updatedAt }), onDone)}
      secondary={(blocked) => <Button type="button" variant={w.approveReportingChanges ? "default" : "outline"} disabled={blocked} onClick={() => change.run(() => addLinesToDraft({ id: draft || null, lines: [line], title: newDraftTitle() }), onDone)}>Add to a draft</Button>}
      extra={
        <div className="space-y-2 border-t border-border pt-3">
          {planned.map((p) => <p key={p.id} className="text-warning-ink">{`"${p.title}" already moves this position on ${formatDisplayDate(p.on)}. Changing it now can stop that one from taking effect.`}</p>)}
          <p className="text-muted-foreground">{w.approveReportingChanges ? "Someone else has to approve reporting changes here. Add it to a draft, then send it from the Changes tab." : "Put it in a draft to change several positions together, or on a later day."}</p>
          {drafts.length ? <label className="flex flex-wrap items-center gap-2"><span className="font-medium">Draft</span><select value={draft} onChange={(e) => setDraft(e.target.value)} className="min-w-0 max-w-full flex-1">{drafts.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}<option value="">New draft</option></select></label> : null}
        </div>
      }
    />
  );
}
