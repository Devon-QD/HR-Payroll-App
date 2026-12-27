"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Workflow } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { EmptyState } from "@/src/components/app/states/states";
import { formatDisplayDate } from "@/src/lib/format";
import { createWorkflow } from "@/src/modules/governance/actions/workspace";
import { WorkflowMenu } from "@/src/modules/governance/components/workflow-menu";
import { useChange } from "@/src/modules/governance/components/use-change";
import type { TemplateRow } from "@/src/modules/governance/data/studio";
import { STARTERS } from "@/src/modules/governance/lib/graph-edit";

export function StudioList({ templates, canEdit, canPublish, inUse }: { templates: TemplateRow[]; canEdit: boolean; canPublish: boolean; /** Leave has been switched to these workflows. */ inUse: boolean }) {
  const router = useRouter();
  const change = useChange();
  const [draft, setDraft] = useState<{ name: string; description: string; starter: string } | null>(null);
  const add = canEdit ? <Button type="button" size="sm" onClick={() => { change.clear(); setDraft({ name: "", description: "", starter: "two" }); }}><Plus />New workflow</Button> : null;
  return (
    <div className="space-y-4">
      {inUse ? null : <p className="rounded-xl border border-info/40 bg-info-bg p-3 text-sm" data-testid="studio-not-in-use">Leave still uses the earlier approval route. Published workflows start working when leave is switched over in <Link href="/governance/settings" className="font-medium underline underline-offset-2">Approval policy</Link>.</p>}
      <div className="flex items-center justify-between gap-3"><p className="text-sm text-muted-foreground">{templates.length} {templates.length === 1 ? "workflow" : "workflows"}</p>{add}</div>
      {templates.length ? (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <li key={t.id} className="relative">
              <Link href={`/governance/studio/${t.id}`} className="block h-full space-y-3 rounded-xl border border-border bg-card p-4 text-sm outline-none hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring/40">
                <span className={cn("flex flex-wrap items-center gap-2", canEdit && "pr-9")}><span className="font-semibold text-heading">{t.name}</span>{t.liveVersion ? <Badge variant={inUse ? "success" : "info"}>{inUse ? "Live" : "Published"}, version {t.liveVersion}</Badge> : <Badge variant="secondary">Not published</Badge>}{t.hasDraft && t.liveVersion ? <Badge variant="warning">Draft</Badge> : null}{t.submitted ? <Badge variant="info">Being checked</Badge> : null}{t.scheduled ? <Badge variant="info">From {formatDisplayDate(t.scheduled)}</Badge> : null}</span>
                {t.description ? <span className="block text-muted-foreground">{t.description}</span> : null}
                <span className="block">{t.stages.join(" → ") || "No stages"}</span>
                <span className="block text-xs text-muted-foreground">{t.uses.length ? `Used for ${t.uses.slice(0, 3).join("; ")}${t.uses.length > 3 ? ` and ${t.uses.length - 3} more` : ""}` : "Not used for any request yet"}{t.open ? ` · ${t.open} open` : ""}</span>
              </Link>
              {canEdit ? <div className="absolute right-2 top-2 flex flex-wrap justify-end"><WorkflowMenu workflow={t} canPublish={canPublish} editHref={`/governance/studio/${t.id}`} /></div> : null}
            </li>
          ))}
        </ul>
      ) : <EmptyState icon={Workflow} title="No workflows yet" description="Start from a ready-made route and change it to suit." action={add} />}
      <Drawer open={draft != null} onOpenChange={(o) => { if (!o) setDraft(null); }} title="New workflow" description="It starts as a draft. Nobody uses it until it is published and given to a kind of request." footer={<><Button type="button" variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button type="button" disabled={change.pending || !draft?.name.trim()} onClick={() => draft && change.run(() => createWorkflow({ name: draft.name, description: draft.description, family: "leave", graph: STARTERS.find((s) => s.id === draft.starter)!.graph() }), (r) => { if (r.ok && r.templateId) router.push(`/governance/studio/${r.templateId}`); })}>{change.pending ? "Creating…" : "Create draft"}</Button></>}>
        {draft ? (
          <div className="space-y-4 text-sm">
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            <div><label htmlFor="wf-name" className="block font-medium">Name</label><Input id="wf-name" className="mt-1.5" placeholder="e.g. Vacation leave, clerical staff" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
            <div><label htmlFor="wf-about" className="block font-medium">Description (optional)</label><Input id="wf-about" className="mt-1.5" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></div>
            <fieldset className="space-y-2"><legend className="font-medium">Start from</legend>{STARTERS.map((s) => <label key={s.id} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3", draft.starter === s.id && "border-primary bg-tint")}><input type="radio" name="starter" className="mt-0.5" checked={draft.starter === s.id} onChange={() => setDraft({ ...draft, starter: s.id })} /><span><span className="font-medium">{s.name}</span><span className="block text-muted-foreground">{s.about}</span></span></label>)}</fieldset>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
