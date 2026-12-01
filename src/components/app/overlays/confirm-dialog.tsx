"use client";

import {
  useCallback,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/src/components/app/overlays/modal";

export type ConfirmOptions = {
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Destructive actions get a red confirm button. */
  tone?: "default" | "destructive";
};

export type ConfirmDialogProps = ConfirmOptions & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  /** Disables the buttons while the confirmed action runs. */
  pending?: boolean;
  children?: ReactNode;
};

/**
 * Themed, accessible replacement for `window.confirm`. Focus starts on Cancel
 * (the safe choice) and returns to the trigger on close; Escape cancels.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "default",
  pending = false,
  children,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
      title={title}
      description={description}
      size="sm"
      showCloseButton={false}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            autoFocus
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === "destructive" ? "destructive" : "default"}
            disabled={pending}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}

/**
 * Promise-style confirm for event handlers that used `window.confirm`:
 *
 *   const [confirm, confirmDialog] = useConfirm();
 *   if (!(await confirm({ title: "Delete?", tone: "destructive" }))) return;
 *   …
 *   return <>{…}{confirmDialog}</>;
 */
export function useConfirm(): [
  (options: ConfirmOptions) => Promise<boolean>,
  ReactNode,
] {
  const [state, setState] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const settle = useCallback((value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setState(null);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    // A second request cancels the first.
    resolver.current?.(false);
    setState(options);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const dialog = (
    <ConfirmDialog
      {...(state ?? { title: "" })}
      open={state !== null}
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
      onConfirm={() => settle(true)}
    />
  );

  return [confirm, dialog];
}

/**
 * Confirm-before-submit for `<form onSubmit>` (server-action forms that used
 * a native confirm prompt and `event.preventDefault()`). The first submit is
 * held; on confirm the form is re-submitted with the same submitter, so
 * server actions and pending state behave exactly as before.
 *
 *   const confirmSubmit = useConfirmSubmit();
 *   <form action={action} onSubmit={confirmSubmit.handler({ title: "Delete?" })}>
 *   {confirmSubmit.dialog}
 *
 * Pass a function returning `null` to skip confirmation for that submit.
 */
export function useConfirmSubmit() {
  const [confirm, dialog] = useConfirm();
  const bypass = useRef(false);

  const handler = useCallback(
    (
      options:
        | ConfirmOptions
        | ((event: React.FormEvent<HTMLFormElement>) => ConfirmOptions | null),
    ) =>
      (event: React.FormEvent<HTMLFormElement>) => {
        if (bypass.current) {
          bypass.current = false;
          return;
        }
        const resolved =
          typeof options === "function" ? options(event) : options;
        if (!resolved) return;

        event.preventDefault();
        const form = event.currentTarget;
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        void confirm(resolved).then((ok) => {
          if (!ok || !form.isConnected) return;
          bypass.current = true;
          form.requestSubmit(
            submitter instanceof HTMLElement && form.contains(submitter)
              ? submitter
              : undefined,
          );
        });
      },
    [confirm],
  );

  return { handler, dialog };
}

/** Splits a legacy `window.confirm` message ("Question?\n\nDetail") in two. */
export function confirmCopy(message: string): Pick<
  ConfirmOptions,
  "title" | "description"
> {
  const [title, ...rest] = message.split(/\n\s*\n/);
  return {
    title: title?.trim() ?? message,
    description: rest.join("\n\n").trim() || undefined,
  };
}
