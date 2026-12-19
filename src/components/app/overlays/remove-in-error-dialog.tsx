"use client";

import { useId, useState, useTransition, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Modal } from "@/src/components/app/overlays/modal";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";

export type RemoveInErrorResult = { ok: true; message?: string } | { ok: false; message: string };

/**
 * "Remove — added in error": a reason is required and kept in the audit
 * trail. When `blockedReasons` is given the dialog only explains, in plain
 * words, why the entry stays (with counts), and offers no Remove button.
 */
export function RemoveInErrorDialog({
  open,
  onOpenChange,
  title,
  description,
  blockedReasons,
  blockedHint,
  confirmLabel = "Remove",
  onRemove,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Non-empty: it cannot be removed, for these reasons. */
  blockedReasons?: string[];
  /** What to do instead, shown under the reasons. */
  blockedHint?: ReactNode;
  confirmLabel?: string;
  onRemove: (reason: string) => Promise<RemoveInErrorResult>;
  children?: ReactNode;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const blocked = (blockedReasons?.length ?? 0) > 0;

  function close(next: boolean) {
    if (pending) return;
    if (!next) {
      setReason("");
      setError(null);
    }
    onOpenChange(next);
  }

  function submit() {
    if (reason.trim().length < 3) {
      setError("Say briefly why it was added in error.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await onRemove(reason.trim());
      if (result.ok) {
        setReason("");
        onOpenChange(false);
      } else {
        setError(result.message);
      }
    });
  }

  return (
    <Modal
      open={open}
      onOpenChange={close}
      title={title}
      description={description}
      size="sm"
      showCloseButton={false}
      footer={
        <>
          <Button type="button" variant="outline" autoFocus disabled={pending} onClick={() => close(false)}>
            {blocked ? "Close" : "Cancel"}
          </Button>
          {blocked ? null : (
            <Button type="button" variant="destructive" disabled={pending} onClick={submit}>
              {pending ? "Removing…" : confirmLabel}
            </Button>
          )}
        </>
      }
    >
      {children}
      {blocked ? (
        <div className="space-y-2 text-sm">
          <p className="font-medium">It can&apos;t be removed because:</p>
          <ul className="list-disc space-y-1 pl-5">
            {blockedReasons!.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {blockedHint ? <p className="text-muted-foreground">{blockedHint}</p> : null}
        </div>
      ) : (
        <div>
          <FieldLabel htmlFor={`${id}-reason`}>What was the mistake?</FieldLabel>
          <Textarea
            id={`${id}-reason`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            maxLength={500}
            className="mt-2"
            placeholder="For example: added to the wrong person"
          />
          <FieldHint className="mt-1.5">Kept in the audit trail with who removed it.</FieldHint>
        </div>
      )}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </Modal>
  );
}
