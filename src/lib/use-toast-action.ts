"use client";

import { useRef, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

import { submitKeepingValues, type KeepValuesOptions } from "@/src/lib/use-keep-values-form-action";

type Result = { status: string; message: string };

/**
 * A form action that reports its result as a toast from the action itself,
 * so the message still shows when the form disappears on success (the row
 * it sat in was approved, withdrawn or discarded).
 */
export function useToastAction<S extends Result>(
  action: (previous: S, formData: FormData) => Promise<S>,
  idle: S,
  onSuccess?: (result: S) => void,
): [(formData: FormData) => void, boolean] {
  const [pending, startTransition] = useTransition();
  const run = (formData: FormData) => {
    startTransition(async () => {
      const result = await action(idle, formData);
      if (result.status === "success") {
        toast.success(result.message);
        onSuccess?.(result);
      } else if (result.status === "error") {
        toast.error(result.message);
      }
    });
  };
  return [run, pending];
}

/**
 * `useToastAction` for a form that must keep what was typed when the server
 * refuses a field: returns an `onSubmit` handler (use it instead of
 * `action`). With `resetOnSuccess` the form clears after a successful
 * submission, before the following render, so controlled fields stay in step.
 * See use-keep-values-form-action.ts for why.
 */
export function useToastFormAction<S extends Result>(
  action: (previous: S, formData: FormData) => Promise<S>,
  idle: S,
  onSuccess?: (result: S) => void,
  options: KeepValuesOptions = {},
): [(event: FormEvent<HTMLFormElement>) => void, boolean] {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [run, pending] = useToastAction(action, idle, (result) => {
    if (options.resetOnSuccess) formRef.current?.reset();
    onSuccess?.(result);
  });
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    formRef.current = event.currentTarget;
    submitKeepingValues(run)(event);
  };
  return [onSubmit, pending];
}
