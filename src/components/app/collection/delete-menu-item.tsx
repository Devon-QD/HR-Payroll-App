"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Hint } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  useDeleteConfirm,
  type DeleteConfirmOptions,
} from "@/src/components/app/overlays/delete-confirm";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";

/**
 * One way to delete, everywhere (v0.215.0):
 * - lists: the row's ⋯ menu, Edit first, Delete last in red;
 * - a record's own page: Delete last in the ⋯ / More menu;
 * - Delete opens the shared window (delete-confirm.tsx);
 * - when it cannot go, Delete is greyed with a one-line reason;
 * - hidden while deleting is switched off (Settings → Security switches).
 */

/** What a delete action may return; anything else counts as success. */
export type DeleteOutcome =
  | void
  | undefined
  | null
  | { status?: string; ok?: boolean; message?: string; redirectTo?: string };

export type DeletePreview =
  | { ok: true; name?: string; noun?: string; removes?: string[] }
  | { ok: false; message: string };

export type DeleteRequest = Omit<DeleteConfirmOptions, "blockedReason"> & {
  /** Runs after the person confirms. Reuse the existing server action. */
  onConfirm: (answer: { reason: string }) => Promise<DeleteOutcome> | DeleteOutcome;
  /** Asks the server first what goes with it, or why it cannot go. */
  loadPreview?: () => Promise<DeletePreview>;
  /** Toast when the action returns no message. Default "Deleted." */
  successMessage?: string;
  /** Where to go afterwards (the action's own redirectTo wins). */
  redirectTo?: string;
  /** Refresh the page data afterwards. Default true. */
  refresh?: boolean;
  onDone?: () => void;
};

function isRedirectSignal(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

function failed(outcome: DeleteOutcome): string | null {
  if (!outcome || typeof outcome !== "object") return null;
  if (outcome.ok === false || outcome.status === "error") {
    return outcome.message || "It could not be deleted. Try again.";
  }
  return null;
}

/**
 * The engine behind every Delete: preview → confirm → action → toast.
 * Returns `[run, dialog]`; render `dialog` somewhere that stays mounted.
 */
export function useDeleteRunner(): [
  (request: DeleteRequest) => Promise<boolean>,
  ReactNode,
  boolean,
] {
  const router = useRouter();
  const [askDelete, dialog] = useDeleteConfirm();
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (request: DeleteRequest) => {
      const { onConfirm, loadPreview, successMessage, redirectTo, refresh = true, onDone, ...copy } = request;
      let options: DeleteConfirmOptions = copy;
      if (loadPreview) {
        setBusy(true);
        let preview: DeletePreview;
        try {
          preview = await loadPreview();
        } catch {
          preview = { ok: false, message: "We could not check this just now. Try again." };
        } finally {
          setBusy(false);
        }
        if (!preview.ok) {
          await askDelete({ ...copy, blockedReason: preview.message });
          return false;
        }
        options = {
          ...copy,
          name: preview.name ?? copy.name,
          noun: preview.noun ?? copy.noun,
          removes: preview.removes ?? copy.removes,
        };
      }
      const answer = await askDelete(options);
      if (!answer) return false;
      setBusy(true);
      let outcome: DeleteOutcome;
      try {
        outcome = await onConfirm(answer);
      } catch (error) {
        // A server action that ends in redirect() rejects with Next's redirect
        // signal while the router already moves on: that is a success.
        if (isRedirectSignal(error)) {
          toast.success(successMessage || (options.verb === "Remove" ? "Removed." : "Deleted."));
          onDone?.();
          return true;
        }
        outcome = { ok: false, message: "It could not be deleted. Try again." };
      } finally {
        setBusy(false);
      }
      const error = failed(outcome);
      if (error) {
        toast.error(error, { duration: 15000 });
        return false;
      }
      const message =
        (outcome && typeof outcome === "object" && outcome.message) ||
        successMessage ||
        (options.verb === "Remove" ? "Removed." : "Deleted.");
      toast.success(message);
      onDone?.();
      const target =
        (outcome && typeof outcome === "object" && outcome.redirectTo) || redirectTo;
      // Replace: the page of something just deleted should not be "Back".
      if (target) router.replace(target);
      if (refresh) router.refresh();
      return true;
    },
    [askDelete, router],
  );

  return [run, dialog, busy];
}

const DeleteHostContext = createContext<((request: DeleteRequest) => Promise<boolean>) | null>(null);

/**
 * Keeps the delete window alive after its menu closes. RowActionsMenu,
 * RowDeleteMenu and OverflowMenu already include one; wrap other menus.
 */
export function DeleteMenuHost({ children }: { children: ReactNode }) {
  const outer = useContext(DeleteHostContext);
  const [run, dialog] = useDeleteRunner();
  if (outer) return <>{children}</>;
  return (
    <DeleteHostContext.Provider value={run}>
      {children}
      {dialog}
    </DeleteHostContext.Provider>
  );
}

export type DeleteMenuItemProps = DeleteRequest & {
  /** Menu words. Default "Delete" (or "Remove"). */
  label?: string;
  /** Greys the item out with this one-line reason. */
  blockedReason?: string | null;
  /** Divider above (default true: Delete sits apart, last). */
  separated?: boolean;
  testId?: string;
  /** Still show while deleting is switched off (for "Remove", which is not a delete). */
  ignoreDeletionSwitch?: boolean;
};

/** The red Delete item, last in a ⋯ menu. Opens the shared window. */
export function DeleteMenuItem({
  label,
  blockedReason,
  separated = true,
  testId,
  ignoreDeletionSwitch,
  ...request
}: DeleteMenuItemProps) {
  const run = useContext(DeleteHostContext);
  const deletionAllowed = useRecordDeletionAllowed();
  const verb = request.verb ?? "Delete";
  if (!ignoreDeletionSwitch && verb === "Delete" && !deletionAllowed) return null;
  const blocked = Boolean(blockedReason);
  return (
    <>
      {separated ? <DropdownMenuSeparator /> : null}
      <DropdownMenuItem
        variant="destructive"
        disabled={blocked}
        data-testid={testId}
        className={blocked ? "flex-col items-start gap-0.5" : undefined}
        onClick={() => {
          if (blocked) return;
          if (!run) {
            if (process.env.NODE_ENV !== "production") {
              console.error("DeleteMenuItem needs a DeleteMenuHost (or RowActionsMenu / OverflowMenu) around its menu.");
            }
            return;
          }
          void run(request);
        }}
      >
        <span>{label ?? verb}</span>
        {blocked ? (
          <span className="text-xs font-normal text-muted-foreground" data-testid={testId ? `${testId}-blocked` : undefined}>
            {blockedReason}
          </span>
        ) : null}
      </DropdownMenuItem>
    </>
  );
}

/**
 * A row's ⋯ menu for client lists: any items you pass (Edit first), then
 * Delete last. Renders nothing when it would be empty.
 */
export function RowDeleteMenu({
  label,
  children,
  testId,
  className,
  hasOtherItems,
  showDelete = true,
  ...item
}: DeleteMenuItemProps & {
  /** Accessible name for the ⋯ button, e.g. "More for Christmas Day". */
  label: string;
  /** Items above Delete (Edit first). */
  children?: ReactNode;
  className?: string;
  /** Set when children always render something (keeps the menu when deleting is off). */
  hasOtherItems?: boolean;
  /** False: this person may not delete it — only the other items show. */
  showDelete?: boolean;
}) {
  const deletionAllowed = useRecordDeletionAllowed();
  const verb = item.verb ?? "Delete";
  const showsDelete = showDelete && (item.ignoreDeletionSwitch || verb !== "Delete" || deletionAllowed);
  const [open, setOpen] = useState(false);
  if (!showsDelete && !hasOtherItems) return null;
  return (
    <DeleteMenuHost>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <Hint label={label}>
          <DropdownMenuTrigger
            className={cn(
              "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-hover hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:outline-none",
              className,
            )}
            type="button"
            aria-label={label}
            data-testid={testId ? `${testId}-menu` : undefined}
            data-row-action
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          {children}
          {showsDelete ? (
            <DeleteMenuItem {...item} testId={testId} separated={Boolean(children) && item.separated !== false} />
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </DeleteMenuHost>
  );
}
