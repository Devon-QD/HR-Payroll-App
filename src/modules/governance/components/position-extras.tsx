"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RemoveInErrorDialog } from "@/src/components/app/overlays/remove-in-error-dialog";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { todayIsoDate } from "@/src/lib/today";
import { addExtraPosition, endExtraPosition, removeExtraPosition, setPositionDetails } from "@/src/modules/governance/actions/workspace";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { Workspace } from "@/src/modules/governance/data/workspace";

/** Classification, location and extra holders of one position. Part of the position panel. */
export function PositionExtras({ workspace: w, positionId, canEdit }: { workspace: Workspace; positionId: string; canEdit: boolean }) {
  const [extra, setExtra] = useState({ employeeId: "", from: todayIsoDate(), to: "" });
  const change = useChange();
  const router = useRouter();
  const deletionAllowed = useRecordDeletionAllowed();
  const [removing, setRemoving] = useState<{ employeeId: string; name: string } | null>(null);
  const seat = w.positions.find((p) => p.id === positionId);
  if (!seat || seat.isGovernance) return null;
  const seconds = w.people.filter((p) => p.secondaryPositionIds.includes(seat.id));
  return (
          <div className="space-y-5 border-t border-border pt-4 text-sm" data-testid="position-extras">
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="seat-class" className="block font-medium">Classification</label><select id="seat-class" className="mt-1.5 w-full" disabled={!canEdit || change.pending} value={seat.classificationId ?? ""} onChange={(e) => change.run(() => setPositionDetails({ positionIds: [seat.id], classificationId: e.target.value || null }))}><option value="">Not classed</option>{w.classifications.filter((c) => c.isActive || c.id === seat.classificationId).map((c) => <option key={c.id} value={c.id}>{c.name}{c.isActive ? "" : " (switched off)"}</option>)}</select></div>
              <div><label htmlFor="seat-place" className="block font-medium">Location</label><select id="seat-place" className="mt-1.5 w-full" disabled={!canEdit || change.pending} value={seat.locationId ?? ""} onChange={(e) => change.run(() => setPositionDetails({ positionIds: [seat.id], locationId: e.target.value || null }))}><option value="">Not set</option>{w.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
            </div>
            <section className="space-y-2">
              <h3 className="font-semibold text-heading">Held as an extra position</h3>
              {seconds.length ? <ul className="divide-y divide-border rounded-lg border border-border">{seconds.map((p) => { const h = p.id; return <li key={h} className="flex items-center gap-2 px-3 py-2"><span className="flex-1">{p.name}</span><Badge variant="info">Extra position</Badge>{canEdit ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => change.run(() => endExtraPosition({ employeeId: h, positionId: seat.id }))}>End</Button> : null}{canEdit && deletionAllowed ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => setRemoving({ employeeId: h, name: p.name })}>Remove</Button> : null}</li>; })}</ul> : <p className="text-muted-foreground">Nobody</p>}
            </section>
            {canEdit && seat.isActive ? (
              <section className="space-y-3 rounded-lg border border-border p-3">
                <h3 className="font-semibold text-heading">Give someone this as an extra position</h3>
                <select aria-label="Employee" className="w-full" value={extra.employeeId} onChange={(e) => setExtra({ ...extra, employeeId: e.target.value })}><option value="">Choose an employee</option>{w.people.filter((p) => !p.isBoard && !seat.holderIds.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <div className="grid grid-cols-2 gap-2"><Input aria-label="First day" type="date" value={extra.from} onChange={(e) => setExtra({ ...extra, from: e.target.value })} /><Input aria-label="Last day, optional" type="date" value={extra.to} min={extra.from} onChange={(e) => setExtra({ ...extra, to: e.target.value })} /></div>
                <Button type="button" size="sm" disabled={!extra.employeeId || change.pending} onClick={() => change.run(() => addExtraPosition({ employeeId: extra.employeeId, positionId: seat.id, from: extra.from, to: extra.to || null }), () => setExtra({ employeeId: "", from: todayIsoDate(), to: "" }))}>Add</Button>
              </section>
            ) : null}
            <RemoveInErrorDialog
              open={removing != null}
              onOpenChange={(next) => { if (!next) setRemoving(null); }}
              title={`Remove this extra position from ${removing?.name ?? "them"}?`}
              description="Use this only if it was added in error: it is deleted as if it was never added. If it was real, use End instead so the history stays true."
              onRemove={async (reason) => {
                const result = await removeExtraPosition({ employeeId: removing!.employeeId, positionId: seat.id, reason });
                if (result.ok) { toast.success(result.message); router.refresh(); }
                return result;
              }}
            />
          </div>
  );
}
