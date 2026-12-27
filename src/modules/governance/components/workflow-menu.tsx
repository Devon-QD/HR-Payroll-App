"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { archiveWorkflow, copyWorkflow, deleteWorkflow, renameWorkflow } from "@/src/modules/governance/actions/workspace";
import { useChange } from "@/src/modules/governance/components/use-change";
import { CATEGORIES } from "@/src/modules/governance/lib/library";

export type ManagedWorkflow = { id: string; name: string; description: string | null; /** Published, or waiting for its date. */ published: boolean; uses: string[]; open: number; /** The category chosen for it. */ family: string; /** Who archived it, and when. */ archived: string | null };

/** Edit, copy, archive and delete for one workflow, on its card and in the designer. */
export function WorkflowMenu({ workflow: w, canPublish, editHref, onDeleted }: { workflow: ManagedWorkflow; canPublish: boolean; editHref?: string; onDeleted?: () => void }) {
  const router = useRouter();
  const change = useChange();
  const [confirm, confirmDialog] = useConfirm();
  const [draft, setDraft] = useState<{ name: string; description: string; family: string } | null>(null);
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();
  const uses = w.uses.length ? `It is used for ${w.uses.slice(0, 3).join("; ")}${w.uses.length > 3 ? ` and ${w.uses.length - 3} more` : ""}. Those requests then follow the next rule that fits.` : "No request uses it.";
  const open = w.open ? `${w.open} open ${w.open === 1 ? "request finishes" : "requests finish"} on it as started.` : "";
  const mayRetire = canPublish || (!w.published && !w.uses.length);
  const archive = async () => {
    if (w.archived || (await confirm({ title: `Archive "${w.name}"?`, description: [uses, open, "Its versions are kept, and you can bring it back."].filter(Boolean).join(" "), confirmLabel: "Archive workflow" }))) change.run(() => archiveWorkflow({ templateId: w.id, archive: !w.archived }));
  };
  const remove = async () => {
    const yes = await confirm({
      title: `Delete "${w.name}"?`,
      description: [
        uses,
        open,
        "Past requests keep their record. This cannot be undone.",
      ].filter(Boolean).join(" "),
      confirmLabel: "Delete workflow",
      tone: "destructive",
    });
    if (yes) change.run(() => deleteWorkflow(w.id), onDeleted);
  };
  return (
    <>
      <OverflowMenu
        label={`Actions for ${w.name}`}
        items={[
          ...(editHref ? [{ key: "edit", label: "Edit stages", href: editHref }] : []),
          { key: "details", label: "Edit details", onSelect: () => { change.clear(); setDraft({ name: w.name, description: w.description ?? "", family: w.family }); } },
          { key: "copy", label: "Make a copy", disabled: change.pending, onSelect: () => change.run(() => copyWorkflow(w.id), (r) => { if (r.ok && r.templateId) router.push(`/governance/studio/${r.templateId}`); }) },
          ...(w.archived || mayRetire ? [{ key: "archive", label: w.archived ? "Bring back" : "Archive", disabled: change.pending, onSelect: () => void archive() }] : []),
          ...(deletionAllowed && mayRetire ? [{ key: "delete", label: "Delete", destructive: true, separatorBefore: true, disabled: change.pending, onSelect: () => void remove() }] : []),
        ]}
      />
      {confirmDialog}
      <Drawer open={draft != null} onOpenChange={(o) => { if (!o) setDraft(null); }} title="Workflow details" description="The stages stay as they are." footer={<><Button type="button" variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button type="button" disabled={change.pending || !draft?.name.trim()} onClick={() => draft && change.run(() => renameWorkflow({ templateId: w.id, ...draft }), () => setDraft(null))}>{change.pending ? "Saving…" : "Save"}</Button></>}>
        {draft ? (
          <div className="space-y-4 text-sm">
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            <div><label htmlFor={`wf-name-${w.id}`} className="block font-medium">Name</label><Input id={`wf-name-${w.id}`} className="mt-1.5" maxLength={120} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
            <div><label htmlFor={`wf-about-${w.id}`} className="block font-medium">Description (optional)</label><Input id={`wf-about-${w.id}`} className="mt-1.5" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></div>
            {w.uses.length ? <p className="text-muted-foreground">The library files it by what it is used for.</p> : <div><label htmlFor={`wf-family-${w.id}`} className="block font-medium">Category</label><select id={`wf-family-${w.id}`} className="mt-1.5 w-full" value={draft.family} onChange={(e) => setDraft({ ...draft, family: e.target.value })}>{CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
          </div>
        ) : null}
      </Drawer>
      {change.error && !draft ? <p role="alert" className="basis-full text-sm text-destructive">{change.error}</p> : null}
    </>
  );
}
