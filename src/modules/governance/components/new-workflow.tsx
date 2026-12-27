"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { createWorkflow } from "@/src/modules/governance/actions/workspace";
import { useChange } from "@/src/modules/governance/components/use-change";
import { STARTERS } from "@/src/modules/governance/lib/graph-edit";
import { CATEGORIES, type CategoryId } from "@/src/modules/governance/lib/library";

/** The button and its form, on the library page and in the Studio's library panel. */
export function NewWorkflow({ short = false }: { /** "New", where there is little room. */ short?: boolean }) {
  const router = useRouter();
  const change = useChange();
  const [draft, setDraft] = useState<{ name: string; description: string; family: CategoryId; starter: string } | null>(null);
  const starters = STARTERS.filter((s) => !s.only || s.only === draft?.family);
  const create = () => draft && change.run(() => createWorkflow({ name: draft.name, description: draft.description, family: draft.family, graph: STARTERS.find((s) => s.id === draft.starter)!.graph() }), (r) => { if (r.ok && r.templateId) router.push(`/governance/studio/${r.templateId}`); });
  return (
    <>
      <Button type="button" size="sm" variant={short ? "outline" : "default"} aria-label="New workflow" onClick={() => { change.clear(); setDraft({ name: "", description: "", family: "leave", starter: "two" }); }}><Plus />{short ? "New" : "New workflow"}</Button>
      <Drawer open={draft != null} onOpenChange={(o) => { if (!o) setDraft(null); }} title="New workflow" description="It starts as a draft. Nobody uses it until it is published and given to a kind of request." footer={<><Button type="button" variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button type="button" disabled={change.pending || !draft?.name.trim()} onClick={create}>{change.pending ? "Creating…" : "Create draft"}</Button></>}>
        {draft ? (
          <div className="space-y-4 text-sm">
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            <div><label htmlFor="wf-name" className="block font-medium">Name</label><Input id="wf-name" className="mt-1.5" maxLength={120} placeholder="e.g. Vacation leave, clerical staff" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
            <div><label htmlFor="wf-about" className="block font-medium">Description (optional)</label><Input id="wf-about" className="mt-1.5" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></div>
            <div><label htmlFor="wf-family" className="block font-medium">Category</label><select id="wf-family" className="mt-1.5 w-full" value={draft.family} onChange={(e) => { const family = e.target.value as CategoryId; setDraft({ ...draft, family, starter: family === "appraisal" ? "appraisal" : "two" }); }}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>{draft.family === "appraisal" ? <p className="mt-1.5 text-xs text-muted-foreground">Appraisals do not run on workflows yet. You can prepare one now.</p> : null}</div>
            <fieldset className="space-y-2"><legend className="font-medium">Start from</legend>{starters.map((s) => <label key={s.id} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3", draft.starter === s.id && "border-primary bg-tint")}><input type="radio" name="starter" className="mt-0.5" checked={draft.starter === s.id} onChange={() => setDraft({ ...draft, starter: s.id })} /><span><span className="font-medium">{s.name}</span><span className="block text-muted-foreground">{s.about}</span></span></label>)}</fieldset>
          </div>
        ) : null}
      </Drawer>
    </>
  );
}
