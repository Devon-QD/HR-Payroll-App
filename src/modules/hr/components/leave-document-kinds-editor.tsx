"use client";

import { useRouter } from "next/navigation";
import { Plus, Save, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { Input } from "@/components/ui/input";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { useToastAction, useToastFormAction } from "@/src/lib/use-toast-action";
import {
  deleteLeaveDocumentKind,
  saveLeaveDocumentKind,
  type LeaveDocumentKindState,
} from "@/src/modules/hr/actions/manage-leave-document-kinds";

const idle: LeaveDocumentKindState = { status: "idle", message: "" };

export type LeaveDocumentKindRow = {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  usedBy: string[];
};

function KindRow({ kind }: { kind: LeaveDocumentKindRow }) {
  const router = useRouter();
  const [save, saving] = useToastAction(saveLeaveDocumentKind, idle, () => router.refresh());
  const [remove, removing] = useToastAction(deleteLeaveDocumentKind, idle, () => router.refresh());
  const [confirm, confirmDialog] = useConfirm();
  const busy = saving || removing;
  return (
    <li className="rounded-lg border border-border p-3" data-testid="leave-document-kind-row">
      <form onSubmit={submitKeepingValues(save)} className="grid items-end gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto_auto]">
        <input type="hidden" name="id" value={kind.id} />
        <label className="grid gap-1.5 text-sm">
          <span className="text-muted-foreground">Name</span>
          <Input name="name" defaultValue={kind.name} maxLength={80} required disabled={busy} />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="text-muted-foreground">Description</span>
          <Input name="description" defaultValue={kind.description ?? ""} maxLength={300} disabled={busy} />
        </label>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="isActive" defaultChecked={kind.isActive} className="size-4" disabled={busy} />
          Offered
        </label>
        <div className="flex gap-2">
          <Button type="submit" size="sm" variant="outline" disabled={busy}>
            <Save />
            Save
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={`Delete ${kind.name}`}
            disabled={busy}
            onClick={async () => {
              const ok = await confirm({
                title: `Delete "${kind.name}"?`,
                description: "Requests already sent keep the name.",
                confirmLabel: "Delete",
                tone: "destructive",
              });
              if (!ok) return;
              const data = new FormData();
              data.set("id", kind.id);
              remove(data);
            }}
          >
            <Trash2 />
          </Button>
        </div>
      </form>
      {confirmDialog}
      <p className="mt-2 text-xs text-muted-foreground">
        {kind.usedBy.length > 0 ? `Asked for by ${kind.usedBy.join(", ")}.` : "No leave type asks for it yet."}
      </p>
    </li>
  );
}

/** Settings → Leave → Document kinds: what a leave type's document rules can ask for. */
export function LeaveDocumentKindsEditor({ kinds }: { kinds: LeaveDocumentKindRow[] }) {
  const router = useRouter();
  const [onAdd, adding] = useToastFormAction(saveLeaveDocumentKind, idle, () => router.refresh(), { resetOnSuccess: true });
  return (
    <div className="space-y-4" data-testid="leave-document-kinds">
      {kinds.length > 0 ? (
        <ul className="space-y-3">
          {kinds.map((kind) => (
            <KindRow key={kind.id} kind={kind} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No document kinds yet. Rules can still ask for any supporting document.</p>
      )}
      <form
        onSubmit={onAdd}
        className="grid items-end gap-3 rounded-lg border border-dashed border-border p-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]"
        data-testid="leave-document-kind-add"
      >
        <label className="grid gap-1.5 text-sm">
          <span className="text-muted-foreground">New document</span>
          <Input name="name" maxLength={80} required disabled={adding} placeholder="e.g. Hospital discharge note" />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="text-muted-foreground">Description</span>
          <Input name="description" maxLength={300} disabled={adding} />
        </label>
        <Button type="submit" size="sm" disabled={adding}>
          <Plus />
          Add
        </Button>
      </form>
    </div>
  );
}
