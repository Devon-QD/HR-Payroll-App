"use client";

import { useEffect, useState } from "react";
import { ArrowRight, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Modal } from "@/src/components/app/overlays/modal";
import { reviewImpact } from "@/src/modules/governance/actions/workspace";
import type { Impact, ProposedChange } from "@/src/modules/governance/services/impact";

/** Nothing from the chart or the matrix is saved until this has been read. */
export function ImpactDialog({ title, summary, change, pending, error, onConfirm, onClose, confirmLabel = "Save change", extra, secondary, hideConfirm = false }: { title: string; summary: React.ReactNode; change: ProposedChange; pending: boolean; error: string | null; onConfirm: () => void; onClose: () => void; confirmLabel?: string; /** Shown under the effect. */ extra?: React.ReactNode; /** Another way on, beside the main button. */ secondary?: (blocked: boolean) => React.ReactNode; hideConfirm?: boolean }) {
  const [found, setFound] = useState<{ key: string; impact: Impact } | null>(null);
  const key = JSON.stringify(change);
  // The effect of an earlier choice is not the effect of this one.
  const impact = found?.key === key ? found.impact : null;
  useEffect(() => {
    let live = true;
    reviewImpact(JSON.parse(key) as ProposedChange).then((i) => { if (live) setFound({ key, impact: i }); }, () => { if (live) setFound({ key, impact: { error: "The effect could not be worked out. Try again.", changes: [], people: 0, waiting: 0 } }); });
    return () => { live = false; };
  }, [key]);
  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => { if (!open && !pending) onClose(); }}
      title={title}
      description={summary}
      footer={<><Button type="button" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>{secondary?.(pending || !impact || impact.error != null)}{hideConfirm ? null : <Button type="button" onClick={onConfirm} disabled={pending || !impact || impact.error != null}>{pending ? "Saving…" : confirmLabel}</Button>}</>}
    >
      <div className="space-y-3 text-sm" data-testid="impact-review" aria-live="polite">
        {error || impact?.error ? <p role="alert" className="text-destructive">{error ?? impact?.error}</p> : null}
        {!impact ? <div className="space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-24 w-full" /></div> : impact.error ? null : (
          <ImpactReport impact={impact} />
        )}
        {extra}
      </div>
    </Modal>
  );
}

/** Whose approval routes change, and how. */
export function ImpactReport({ impact }: { impact: Pick<Impact, "changes" | "people" | "waiting"> }) {
  return (
    <>
      <p>
        {impact.people === 0 ? "No leave approval route changes." : `Leave approval routes change for ${impact.people} ${impact.people === 1 ? "person" : "people"}.`}
        {impact.waiting > 0 ? ` ${impact.waiting} open ${impact.waiting === 1 ? "request follows" : "requests follow"} your rule for open requests. Signatures already given stay as they are.` : ""}
      </p>
      {impact.changes.some((c) => c.worse) ? <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-warning-ink"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />Some requests would be put on hold because nobody could sign them.</p> : null}
      {impact.changes.length ? (
        <ul className="max-h-72 divide-y divide-border overflow-auto rounded-lg border border-border">
          {impact.changes.map((c, i) => (
            <li key={i} className="space-y-0.5 px-3 py-2">
              <p className="font-medium">{c.employee} <span className="font-normal text-muted-foreground">{c.requestType}</span> {c.worse ? <Badge variant="warning">On hold</Badge> : null}</p>
              <p className="flex flex-wrap items-center gap-1.5 text-muted-foreground">{c.before}<ArrowRight className="size-3.5" aria-label="becomes" /><span className="text-foreground">{c.after}</span></p>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
