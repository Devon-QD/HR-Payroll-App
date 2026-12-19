"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bookmark, Columns3, Trash2, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { Modal } from "@/src/components/app/overlays/modal";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { deleteRegisterViewAction, saveRegisterViewAction, type ViewState } from "@/src/modules/registry/actions/registry-view-actions";
import { HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { REGISTER_COLUMNS, registerColumnsParam } from "@/src/modules/registry/lib/register-columns";
import type { SavedRegisterView } from "@/src/modules/registry/services/registry-saved-views";

const IDLE: ViewState = { status: "idle", message: "" };

function DeleteView({ id, name, shared }: { id: string; name: string; shared: boolean }) {
  const [, action, pending] = useToastAction(deleteRegisterViewAction, IDLE);
  const confirmDelete = useConfirmSubmit();
  return (
    <form
      action={action}
      onSubmit={confirmDelete.handler({
        title: `Delete the saved view “${name}”?`,
        description: shared
          ? "It goes for everyone it is shared with. No references change. This can't be undone."
          : "No references change. This can't be undone.",
        confirmLabel: "Delete view",
        tone: "destructive",
      })}
    >
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="icon-sm" variant="ghost" disabled={pending} aria-label={`Delete the view ${name}`}>
        <Trash2 />
      </Button>
      {confirmDelete.dialog}
    </form>
  );
}

/** Saved views of the register: open one, save the current one, delete your own. */
export function RegisterViews({
  views,
  currentQuery,
  canShare,
}: {
  views: SavedRegisterView[];
  /** The register's current query string (no page). */
  currentQuery: string;
  canShare: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const [, action, pending] = useToastAction(saveRegisterViewAction, IDLE, (result) => {
    if (result.status === "success") setRound((now) => now + 1);
  });
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Views"
      description="Filters, sort and columns you use often, kept on the server for you (or for everyone)."
      size="sm"
      trigger={
        <Button variant="outline" data-testid="register-views">
          <Bookmark />
          Views
        </Button>
      }
    >
      <ul className="-mx-1 space-y-0.5" role="list" data-testid="register-view-list">
        <li>
          <Link href="/registry" onClick={() => setOpen(false)} className="flex min-h-9 items-center rounded-md px-2 text-sm hover:bg-muted">
            Default
          </Link>
        </li>
        {views.map((view) => (
          <li key={view.id} className="flex items-center gap-1">
            <Link
              href={view.query ? `/registry?${view.query}` : "/registry"}
              onClick={() => setOpen(false)}
              className={`flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted ${view.query === currentQuery ? "font-medium" : ""}`}
            >
              <span className="truncate">{view.name}</span>
              {view.shared ? (
                <Badge variant="outline">
                  <Users className="size-3" aria-hidden />
                  Shared
                </Badge>
              ) : null}
            </Link>
            {view.mine || (view.shared && canShare) ? <DeleteView id={view.id} name={view.name} shared={view.shared} /> : null}
          </li>
        ))}
      </ul>
      <form key={round} onSubmit={submitKeepingValues(action)} className="mt-4 space-y-3 border-t pt-4">
        <input type="hidden" name="query" value={currentQuery} />
        <label className={LABEL}>
          Save what you see now as
          <Input name="name" required maxLength={60} className="mt-1.5" placeholder="e.g. Board notes this year" />
          <span className={HINT}>Saving under a name you already use replaces that view.</span>
        </label>
        {canShare ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="shared" />
            Share with everyone who can open the register
          </label>
        ) : null}
        <Button type="submit" disabled={pending}>
          <Bookmark />
          {pending ? "Saving…" : "Save view"}
        </Button>
      </form>
    </Modal>
  );
}

/** Choose the register's columns; the choice goes into the URL (and so into saved views). */
export function RegisterColumns({ shown, currentQuery }: { shown: readonly string[]; currentQuery: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>([...shown]);
  function apply() {
    const query = new URLSearchParams(currentQuery);
    const value = registerColumnsParam(chosen);
    if (value) query.set("cols", value);
    else query.delete("cols");
    const encoded = query.toString();
    setOpen(false);
    router.push(encoded ? `/registry?${encoded}` : "/registry");
  }
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setChosen([...shown]);
      }}
      title="Columns"
      description="Reference, subject and status always show. On a phone the list shows as cards."
      size="sm"
      trigger={
        <Button variant="outline" data-testid="register-columns">
          <Columns3 />
          Columns
        </Button>
      }
      footer={
        <Button type="button" onClick={apply}>
          Show these columns
        </Button>
      }
    >
      <div className="grid gap-1.5" data-testid="register-column-choices">
        {REGISTER_COLUMNS.map((column) => (
          <label key={column.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={chosen.includes(column.id)}
              onChange={() => setChosen((now) => (now.includes(column.id) ? now.filter((id) => id !== column.id) : [...now, column.id]))}
            />
            {column.label}
          </label>
        ))}
      </div>
    </Modal>
  );
}
