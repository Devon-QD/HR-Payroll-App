"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import {
  deletePerson,
  type DeletePersonFormState,
} from "@/src/modules/hr/actions/delete-person";

const idle: DeletePersonFormState = { status: "idle", message: "" };

/**
 * "Made in error?" on a person's record (HR, people.manage, while Settings →
 * Deleting records is on). When the person can't be deleted (posted pay,
 * on an open pay run, yourself) it says why instead of offering the button.
 */
export function DeletePersonPanel({
  employeeId,
  displayName,
  employeeNumber,
  blockedMessage,
}: {
  employeeId: string;
  displayName: string;
  /** Staff number; null for Board members (no number is shown for them). */
  employeeNumber: string | null;
  /** Set when the rules refuse it: shown instead of the button. */
  blockedMessage: string | null;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [state, onSubmit, pending] = useKeepValuesFormAction(deletePerson, idle);

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.push(state.redirectTo ?? "/people");
    }
  }, [state, router]);

  return (
    <section
      className="space-y-3 rounded-xl border border-border bg-card p-4"
      data-testid="person-delete-panel"
    >
      <h2 className="text-sm font-semibold text-heading">Made in error?</h2>
      {blockedMessage ? (
        <p className="text-sm text-muted-foreground" data-testid="person-delete-blocked">
          {blockedMessage}
        </p>
      ) : !asking ? (
        <>
          <p className="text-sm text-muted-foreground">
            If {displayName} was added by mistake, you can delete them. They have no pay history.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => setAsking(true)}
            data-testid="delete-person"
          >
            <Trash2 />
            Delete person
          </Button>
        </>
      ) : (
        <form onSubmit={onSubmit} className="space-y-2" data-testid="delete-person-form">
          <input type="hidden" name="employeeId" value={employeeId} />
          <label className="block text-sm font-medium">
            Why delete {displayName}{employeeNumber ? ` (${employeeNumber})` : ""}?
            <Textarea
              name="reason"
              required
              minLength={3}
              rows={2}
              className="mt-1.5"
              placeholder="Added twice by mistake"
            />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              They disappear everywhere and can no longer sign in. Their number is not given out
              again. The record is kept in the audit trail.
            </span>
          </label>
          {state.status === "error" ? (
            <p className="text-sm text-destructive" role="alert" data-testid="delete-person-error">
              {state.message}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" size="sm" disabled={pending || state.status === "success"}>
              {pending ? "Deleting…" : "Delete person"}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(false)}>
              Keep them
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
