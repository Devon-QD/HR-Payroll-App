"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { deleteWorkflow, renameWorkflow } from "@/src/modules/governance/actions/workspace";
import { useChange } from "@/src/modules/governance/components/use-change";

export type ManagedWorkflow = { id: string; name: string; description: string | null; /** Published, or waiting for its date. */ published: boolean; uses: string[]; open: number };

/** Edit and Delete for one workflow, on its card and in the designer. */
export function WorkflowMenu({ workflow: w, canPublish, editHref, onDeleted }: { workflow: ManagedWorkflow; canPublish: boolean; editHref?: string; onDeleted?: () => void }) {
  const change = useChange();
  const [confirm, confirmDialog] = useConfirm();
  const [draft, setDraft] = useState<{ name: string; description: string } | null>(null);
  // Settings → Security switches: no Delete while deleting is off.
  const deletionAllowed = useRecordDeletionAllowed();
  const remove = async () => {
    const yes = await confirm({
      title: `Delete "${w.name}"?`,
      description: [
        w.uses.length ? `It is used for ${w.uses.slice(0, 3).join("; ")}${w.uses.length > 3 ? ` and ${w.uses.length - 3} more` : ""}. Those requests then follow the next rule that fits.` : "No request uses it.",
        w.open ? `${w.open} open ${w.open === 1 ? "request finishes" : "requests finish"} on it as started.` : "",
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
          { key: "details", label: "Edit details", onSelect: () => { change.clear(); setDraft({ name: w.name, description: w.description ?? "" }); } },
          ...(deletionAllowed && (canPublish || (!w.published && !w.uses.length)) ? [{ key: "delete", label: "Delete", destructive: true, separatorBefore: true, disabled: change.pending, onSelect: () => void remove() }] : []),
        ]}
      />
      {confirmDialog}
      <Drawer open={draft != null} onOpenChange={(o) => { if (!o) setDraft(null); }} title="Workflow details" description="The stages stay as they are." footer={<><Button type="button" variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button type="button" disabled={change.pending || !draft?.name.trim()} onClick={() => draft && change.run(() => renameWorkflow({ templateId: w.id, ...draft }), () => setDraft(null))}>{change.pending ? "Saving…" : "Save"}</Button></>}>
        {draft ? (
          <div className="space-y-4 text-sm">
            {change.error ? <p role="alert" className="text-destructive">{change.error}</p> : null}
            <div><label htmlFor={`wf-name-${w.id}`} className="block font-medium">Name</label><Input id={`wf-name-${w.id}`} className="mt-1.5" maxLength={120} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
            <div><label htmlFor={`wf-about-${w.id}`} className="block font-medium">Description (optional)</label><Input id={`wf-about-${w.id}`} className="mt-1.5" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></div>
          </div>
        ) : null}
      </Drawer>
      {change.error && !draft ? <p role="alert" className="basis-full text-sm text-destructive">{change.error}</p> : null}
    </>
  );
}
