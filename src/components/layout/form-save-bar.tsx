"use client";

import { useCallback, useState, type ReactNode } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { FormBottomBar } from "@/src/components/layout/form-bottom-bar";
import { formSaveNote } from "@/src/lib/form-save-note";
import { useFormDirty, useUnsavedChangesWarning } from "@/src/lib/use-unsaved-changes";

type ActionState = { status: string };

/** The <form> this component sits in, once it is on the page. */
function useOwnForm() {
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const ref = useCallback((node: HTMLElement | null) => setForm(node?.closest("form") ?? null), []);
  return [form, ref] as const;
}

function useOwnFormWarning(form: HTMLFormElement | null, state: ActionState | undefined) {
  const dirty = useFormDirty(form, state?.status === "success" || state?.status === "issued" ? state : null);
  return { dirty, dialog: useUnsavedChangesWarning(dirty) };
}

/**
 * Asks before the page is left while the form around it has changes that are
 * not saved. Put it anywhere inside the <form>; pass the action's state when
 * the form stays open after saving.
 */
export function UnsavedFormGuard({ state }: { state?: ActionState }) {
  const [form, ref] = useOwnForm();
  const { dialog } = useOwnFormWarning(form, state);
  return (
    <>
      <span ref={ref} hidden />
      {dialog}
    </>
  );
}

/**
 * Cancel and Save for a long form, always in reach at the bottom of the
 * screen. Says whether there are unsaved changes, and asks before they are
 * left behind. Goes last inside the <form>.
 */
export function FormSaveBar({
  cancelHref,
  cancelLabel = "Cancel",
  state,
  children,
}: {
  cancelHref: string;
  cancelLabel?: string;
  /** The form action's result: a refused save is named in the bar. */
  state?: ActionState;
  /** The Save button, and anything beside it. */
  children: ReactNode;
}) {
  const [form, ref] = useOwnForm();
  const { dirty, dialog } = useOwnFormWarning(form, state);
  const note = formSaveNote(state?.status, dirty);
  return (
    <>
      <span ref={ref} hidden />
      {dialog}
      <FormBottomBar note={note.text} tone={note.tone}>
        <Button nativeButton={false} variant="outline" render={<Link href={cancelHref} />}>
          {cancelLabel}
        </Button>
        {children}
      </FormBottomBar>
    </>
  );
}
