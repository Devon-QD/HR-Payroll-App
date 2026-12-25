"use client";

import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useSelectedIds } from "@/src/components/app/collection/selection";
import { deleteAssets, type DeleteAssetsState } from "@/src/modules/assets/actions/delete-assets";
import { DELETE_CONFIRMATION_WORD } from "@/src/modules/assets/authz/can-delete-assets";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const INITIAL: DeleteAssetsState = { status: "idle" };

/**
 * Permanent delete confirmation (asset administrators only). The user types
 * DELETE; the result is toasted from the action's return value because the
 * dialog closes on success.
 */
export function AssetDeleteDialog({
  open,
  onOpenChange,
  ids,
  title,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ids: string[];
  /** e.g. "Delete AST-00012?" or "Delete 3 assets?" */
  title: string;
  onDeleted: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [state, formAction, pending] = useKeepValuesFormAction(
    async (previous: DeleteAssetsState, formData: FormData) => {
      const result = await deleteAssets(previous, formData);
      if (result.status === "success") {
        toast.success(result.message ?? "Deleted.");
        setTyped("");
        onOpenChange(false);
        onDeleted();
      }
      return result;
    },
    INITIAL, { resetOnSuccess: true },
  );
  const ready = typed.trim().toUpperCase() === DELETE_CONFIRMATION_WORD;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="asset-delete-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            This permanently removes {ids.length === 1 ? "the asset" : "these assets"} from the database, with
            custody history, documents and verification records. Paired items are unpaired, not deleted. It cannot
            be undone; the audit log keeps a record of what was deleted. To keep the history, retire the asset
            instead.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={formAction} className="space-y-3">
          {ids.map((id) => (
            <input key={id} type="hidden" name="id" value={id} />
          ))}
          <label className="block space-y-1.5 text-sm">
            <span>
              Type <span className="font-mono font-semibold">{DELETE_CONFIRMATION_WORD}</span> to confirm
            </span>
            <Input
              name="confirmDelete"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoFocus
              aria-label="Type DELETE to confirm"
            />
          </label>
          {state.status === "error" ? (
            <p role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={!ready || pending}>
              <Trash2 aria-hidden />
              {pending ? "Deleting…" : ids.length === 1 ? "Delete asset" : `Delete ${ids.length} assets`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Delete selected" for the register's bulk bar. */
export function BulkDeleteAssetsButton() {
  const deletionAllowed = useRecordDeletionAllowed();
  const { ids, clear } = useSelectedIds();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  if (!deletionAllowed) return null;
  return (
    <>
      <Button type="button" size="sm" variant="destructive" onClick={() => setOpen(true)} disabled={ids.length === 0}>
        <Trash2 aria-hidden />
        Delete selected
      </Button>
      <AssetDeleteDialog
        open={open}
        onOpenChange={setOpen}
        ids={ids}
        title={ids.length === 1 ? "Delete 1 asset?" : `Delete ${ids.length} assets?`}
        onDeleted={() => {
          clear();
          router.refresh();
        }}
      />
    </>
  );
}
