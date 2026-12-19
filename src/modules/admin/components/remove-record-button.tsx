"use client";

import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DeleteMenuItem,
  RowDeleteMenu,
  useDeleteRunner,
  type DeleteRequest,
} from "@/src/components/app/collection/delete-menu-item";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { previewRecordRemoval, removeRecord } from "@/src/modules/admin/actions/remove-record";
import type { RemovableKind } from "@/src/modules/admin/lib/removable-kinds";

type RemoveRecordProps = {
  kind: RemovableKind;
  id: string;
  /** For the window and the accessible label: "Delete Christmas Day". */
  name?: string;
  /** Overrides where to go afterwards (default: the kind's own, else stay). */
  redirectTo?: string;
  onRemoved?: () => void;
};

/** The shared delete request for a removable kind (see lib/removable-kinds.ts). */
function removeRecordRequest({ kind, id, name, redirectTo, onRemoved }: RemoveRecordProps): DeleteRequest {
  return {
    name,
    // Asks the server what would go with it (or why it cannot go) first.
    loadPreview: () => previewRecordRemoval(kind, id),
    onConfirm: async () => {
      const result = await removeRecord(kind, id);
      return redirectTo && result.status === "success" ? { ...result, redirectTo } : result;
    },
    onDone: onRemoved,
  };
}

/**
 * Permanent delete for a record people added, inside a ⋯ menu (Delete last,
 * in red). Use in RowActionsMenu / OverflowMenu children.
 */
export function RemoveRecordMenuItem(props: RemoveRecordProps & { label?: string; separated?: boolean }) {
  const { label, separated, ...rest } = props;
  return (
    <DeleteMenuItem
      {...removeRecordRequest(rest)}
      label={label}
      separated={separated}
      testId={`remove-${rest.kind}`}
    />
  );
}

/**
 * Permanent delete for a record people added (see lib/removable-kinds.ts).
 * Uses the one shared Delete window: it names the item, lists what goes
 * with it, or explains why it cannot go — before anything is deleted.
 *
 * - `iconOnly` (list rows, or a form's header next to Save): a ⋯ menu with
 *   Delete in it, like every other row.
 * - otherwise (foot of an edit form, a dialog): one red text "Delete" button.
 *
 * Renders nothing while deleting is switched off (Settings → Security switches).
 */
export function RemoveRecordButton({
  kind,
  id,
  name,
  label = "Delete",
  iconOnly = false,
  size = "sm",
  redirectTo,
  onRemoved,
  menuLabel,
}: RemoveRecordProps & {
  label?: string;
  iconOnly?: boolean;
  /** Name of the ⋯ button when `iconOnly` (default "More for {name}"). */
  menuLabel?: string;
  size?: "xs" | "sm" | "default";
}) {
  const [run, dialog, busy] = useDeleteRunner();
  const deletionAllowed = useRecordDeletionAllowed();
  const request = removeRecordRequest({ kind, id, name, redirectTo, onRemoved });

  if (!deletionAllowed) return null;

  if (iconOnly) {
    return (
      <RowDeleteMenu
        {...request}
        label={menuLabel ?? (name ? `More for ${name}` : "More actions")}
        testId={`remove-${kind}`}
      />
    );
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={size}
        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        disabled={busy}
        onClick={() => void run(request)}
        aria-label={name ? `Delete ${name}` : label}
        data-testid={`remove-${kind}`}
        data-remove-id={id}
      >
        <Trash2 />
        {busy ? "Deleting…" : label}
      </Button>
      {dialog}
    </>
  );
}
