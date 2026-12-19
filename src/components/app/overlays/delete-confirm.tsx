"use client";

import {
  useCallback,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Modal } from "@/src/components/app/overlays/modal";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";

/**
 * The one "Delete …?" window (v0.215.0). Every delete in the app asks the
 * same way so people learn it once:
 *
 *   Delete the department “Finance”?
 *   This also deletes: …            (when known)
 *   This can't be undone.
 *   [Why?]                          (only where a reason is already required)
 *   [Type DELETE]                   (only for the high-risk deletes that had it)
 *   [Cancel]  [Delete]
 *
 * "Remove" (taken off a list, not destroyed) uses the same window without
 * the "can't be undone" line. When something cannot be deleted the window
 * only explains why, with a Close button.
 */
export type DeleteConfirmOptions = {
  /** What kind of thing it is: "department", "holiday". Optional. */
  noun?: string;
  /** Its name, shown in quotes. */
  name?: string;
  /** "Delete" (gone for good, default) or "Remove" (taken off a list). */
  verb?: "Delete" | "Remove";
  /** Replaces the generated title when the sentence needs other words. */
  title?: ReactNode;
  /** What goes with it, one line each. */
  removes?: string[];
  /** Extra plain words under the title. */
  detail?: ReactNode;
  /** Ask why (HR and finance records that already require a reason). */
  requireReason?: boolean | { label?: string; placeholder?: string; minLength?: number };
  /** Ask the person to type this word first (high-risk deletes only). */
  typedConfirm?: string;
  /** Confirm button words; defaults to the verb. */
  confirmLabel?: string;
  /** When set, it cannot be deleted: the window explains and offers Close. */
  blockedReason?: ReactNode;
};

export type DeleteConfirmAnswer = { reason: string } | null;

export function deleteConfirmTitle({
  verb = "Delete",
  noun,
  name,
}: Pick<DeleteConfirmOptions, "verb" | "noun" | "name">): string {
  if (noun && name) return `${verb} the ${noun} “${name}”?`;
  if (name) return `${verb} “${name}”?`;
  if (noun) return `${verb} this ${noun}?`;
  return `${verb} this?`;
}

function reasonSettings(requireReason: DeleteConfirmOptions["requireReason"]) {
  if (!requireReason) return null;
  const custom = typeof requireReason === "object" ? requireReason : {};
  return {
    label: custom.label ?? "Why are you deleting it?",
    placeholder: custom.placeholder ?? "For example: added twice by mistake",
    minLength: custom.minLength ?? 3,
  };
}

export function DeleteConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  pending = false,
  error,
  options,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (answer: { reason: string }) => void;
  pending?: boolean;
  /** Shown under the fields when the delete failed (the window stays open). */
  error?: string | null;
  options: DeleteConfirmOptions;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const verb = options.verb ?? "Delete";
  const blocked = options.blockedReason != null && options.blockedReason !== "";
  const askReason = reasonSettings(options.requireReason);
  const typedWord = options.typedConfirm?.trim();
  const typedOk = !typedWord || typed.trim() === typedWord;

  function close(next: boolean) {
    if (pending) return;
    if (!next) {
      setReason("");
      setTyped("");
      setLocalError(null);
    }
    onOpenChange(next);
  }

  function submit() {
    if (askReason && reason.trim().length < askReason.minLength) {
      setLocalError("Say briefly why, so the record shows it.");
      return;
    }
    if (!typedOk) {
      setLocalError(`Type ${typedWord} to confirm.`);
      return;
    }
    setLocalError(null);
    onConfirm({ reason: reason.trim() });
  }

  const title = blocked
    ? options.name
      ? `“${options.name}” can't be ${verb === "Remove" ? "removed" : "deleted"}`
      : `This can't be ${verb === "Remove" ? "removed" : "deleted"}`
    : (options.title ?? deleteConfirmTitle(options));

  const shownError = localError ?? error ?? null;

  return (
    <Modal
      open={open}
      onOpenChange={close}
      title={title}
      size="sm"
      showCloseButton={false}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            autoFocus
            disabled={pending}
            onClick={() => close(false)}
          >
            {blocked ? "Close" : "Cancel"}
          </Button>
          {blocked ? null : (
            <Button
              type="button"
              variant="destructive"
              disabled={pending || !typedOk}
              onClick={submit}
              data-testid="delete-confirm-submit"
            >
              {pending
                ? verb === "Remove"
                  ? "Removing…"
                  : "Deleting…"
                : (options.confirmLabel ?? verb)}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3 text-sm" data-testid="delete-confirm">
        {blocked ? (
          <p data-testid="delete-confirm-blocked">{options.blockedReason}</p>
        ) : (
          <>
            {options.detail ? <div>{options.detail}</div> : null}
            {options.removes?.length ? (
              <div>
                <p>This also {verb === "Remove" ? "removes" : "deletes"}:</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {options.removes.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {verb === "Delete" ? (
              <p className="font-medium text-heading">This can&apos;t be undone.</p>
            ) : null}
            {askReason ? (
              <div>
                <FieldLabel htmlFor={`${id}-reason`}>{askReason.label}</FieldLabel>
                <Textarea
                  id={`${id}-reason`}
                  name="reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  rows={3}
                  maxLength={500}
                  className="mt-2"
                  placeholder={askReason.placeholder}
                />
                <FieldHint className="mt-1.5">Kept in the audit trail with your name.</FieldHint>
              </div>
            ) : null}
            {typedWord ? (
              <div>
                <FieldLabel htmlFor={`${id}-typed`}>
                  Type <span className="font-mono font-semibold">{typedWord}</span> to confirm
                </FieldLabel>
                <Input
                  id={`${id}-typed`}
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  autoComplete="off"
                  className="mt-2"
                  data-testid="delete-confirm-typed"
                />
              </div>
            ) : null}
          </>
        )}
        {shownError ? (
          <p role="alert" className="text-destructive">
            {shownError}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

/**
 * Promise-style delete confirm:
 *
 *   const [askDelete, deleteDialog] = useDeleteConfirm();
 *   const answer = await askDelete({ noun: "holiday", name: "Christmas Day" });
 *   if (!answer) return;           // cancelled
 *   await deleteHoliday(id, answer.reason);
 *   …
 *   return <>{…}{deleteDialog}</>;
 *
 * `askDelete({ blockedReason })` shows why it cannot go and resolves null.
 */
export function useDeleteConfirm(): [
  (options: DeleteConfirmOptions) => Promise<DeleteConfirmAnswer>,
  ReactNode,
] {
  // Options stay after closing so the window does not change while it fades.
  const [options, setOptions] = useState<DeleteConfirmOptions>({});
  const [open, setOpen] = useState(false);
  // Remount per request so typed text and reasons never carry over.
  const [round, setRound] = useState(0);
  const resolver = useRef<((value: DeleteConfirmAnswer) => void) | null>(null);

  const settle = useCallback((value: DeleteConfirmAnswer) => {
    resolver.current?.(value);
    resolver.current = null;
    setOpen(false);
  }, []);

  const ask = useCallback((next: DeleteConfirmOptions) => {
    resolver.current?.(null);
    setRound((n) => n + 1);
    setOptions(next);
    setOpen(true);
    return new Promise<DeleteConfirmAnswer>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const dialog = (
    <DeleteConfirmDialog
      key={round}
      open={open}
      options={options}
      onOpenChange={(next) => {
        if (!next) settle(null);
      }}
      onConfirm={(answer) => settle(answer)}
    />
  );

  return [ask, dialog];
}
