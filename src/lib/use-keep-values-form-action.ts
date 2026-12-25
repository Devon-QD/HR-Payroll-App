"use client";

import { startTransition, useActionState, useCallback, useRef, type FormEvent } from "react";

/**
 * Why this exists: React 19 resets every uncontrolled field after a
 * `<form action={…}>` submission whose action doesn't throw. A server action
 * that refuses a field still *returns* (`{ status: "error", fieldErrors }`),
 * so React treats it as a success and empties the form: everything the person
 * typed is gone. Controlled checkboxes are worse: the DOM box goes back to its
 * default while React state still says ticked, so the next submission sends
 * the wrong value (seen on Settings → Backups in v0.44.0).
 *
 * Submitting through `onSubmit` instead of `action` skips that reset. Forms
 * that should clear after a successful save opt in with `resetOnSuccess`.
 */

type Result = { status: string };

/**
 * An `onSubmit` handler that sends the form's data to `dispatch` inside a
 * transition, without React's automatic reset. The clicked submit button's
 * `name`/`value` is included, like a native submission.
 */
export function submitKeepingValues(dispatch: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent | undefined)?.submitter ?? null;
    const formData = submitter ? new FormData(form, submitter) : new FormData(form);
    startTransition(() => dispatch(formData));
  };
}

/**
 * Runs `onSubmit` handlers in order and stops at the first one that calls
 * `preventDefault()`, e.g. a confirm step that holds the submission:
 * `onSubmit={afterChecks(confirmSubmit.handler({…}), onSubmit)}`.
 */
export function afterChecks(...handlers: Array<(event: FormEvent<HTMLFormElement>) => void>) {
  return (event: FormEvent<HTMLFormElement>) => {
    for (const handler of handlers) {
      if (event.defaultPrevented) return;
      handler(event);
    }
  };
}

/**
 * Wraps an action so that, when it succeeds, the form is reset *before* React
 * commits the new state. The re-render that follows then re-applies every
 * controlled value (ticked boxes stay in step with their state), while
 * uncontrolled fields go back to their defaults.
 */
export function resetOnSuccess<S extends Result>(
  action: (previous: S, formData: FormData) => Promise<S>,
  getForm: () => { reset(): void } | null,
): (previous: S, formData: FormData) => Promise<S> {
  return async (previous, formData) => {
    const result = await action(previous, formData);
    if (result.status === "success") getForm()?.reset();
    return result;
  };
}

export type KeepValuesOptions = {
  /**
   * Clear the form after a successful submission (create forms, composers).
   * Not for a form that edits something saved already: React never updates a
   * <select>'s default, so its choices would jump back to the old ones.
   */
  resetOnSuccess?: boolean;
};

/**
 * `useActionState` for forms that must keep what was typed when the server
 * refuses a field. Use `onSubmit`, not `action`:
 *
 * ```tsx
 * const [state, onSubmit, pending] = useKeepValuesFormAction(saveThing, idle);
 * return <form onSubmit={onSubmit}>…</form>;
 * ```
 *
 * Don't combine with a button `formAction={…}`: that path still resets.
 */
export function useKeepValuesFormAction<S extends Result>(
  action: (previous: S, formData: FormData) => Promise<S>,
  initialState: S,
  options: KeepValuesOptions = {},
): [state: S, onSubmit: (event: FormEvent<HTMLFormElement>) => void, pending: boolean] {
  const formRef = useRef<HTMLFormElement | null>(null);
  // useActionState always runs the action from the latest render.
  const reset = options.resetOnSuccess ?? false;
  const run = (previous: S, formData: FormData) =>
    reset ? resetOnSuccess(action, () => formRef.current)(previous, formData) : action(previous, formData);
  // States are plain objects, so S and Awaited<S> are the same type.
  const [state, dispatch, pending] = useActionState(
    run as unknown as (previous: Awaited<S>, formData: FormData) => Promise<Awaited<S>>,
    initialState as Awaited<S>,
  );

  const onSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      formRef.current = event.currentTarget;
      submitKeepingValues(dispatch)(event);
    },
    [dispatch],
  );

  return [state as S, onSubmit, pending];
}
