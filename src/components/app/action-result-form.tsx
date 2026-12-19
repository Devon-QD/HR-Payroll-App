"use client";

import { useRouter, unstable_rethrow } from "next/navigation";
import { useTransition, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

/** What a one-click server action sends back. */
export type ActionResult = { ok: true } | { ok: false; message: string };

/**
 * A small form for a one-click server action (Submit, Archive, Remove …).
 * When the action says no, its plain-words message shows as a toast instead
 * of the click silently doing nothing. Actions that redirect still redirect.
 */
export function ActionResultForm({
  action,
  fields,
  successMessage,
  children,
  className,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  /** Hidden inputs sent with the click. */
  fields: Record<string, string>;
  /** Toast shown when it worked; leave out for actions that move to a new page. */
  successMessage?: string;
  /** The submit button(s). */
  children: ReactNode;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      try {
        const result = await action(formData);
        if (!result.ok) {
          toast.error(result.message);
          return;
        }
        if (successMessage) toast.success(successMessage);
        router.refresh();
      } catch (error) {
        // redirect() inside the action is not a failure.
        unstable_rethrow(error);
        toast.error("That didn't work. Please refresh the page and try again.");
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className={className}>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
    </form>
  );
}
