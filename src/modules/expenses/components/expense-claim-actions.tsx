"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  cancelExpenseClaim,
  decideExpenseClaim,
  deleteExpenseClaim,
  type ExpenseFormState,
} from "@/src/modules/expenses/actions/manage-expense-claims";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";

const idle: ExpenseFormState = { status: "idle", message: "" };

/** Approver: approve, return for changes, or reject (with a reason). */
export function ExpenseDecisionForm({ claimId }: { claimId: string }) {
  const router = useRouter();
  const [run, pending] = useToastAction(decideExpenseClaim, idle, () => router.refresh());
  // Return and Reject first ask for the reason, then submit on a second click.
  const [asking, setAsking] = useState<"return" | "reject" | null>(null);
  return (
    <form onSubmit={submitKeepingValues(run)} className="space-y-3" data-testid="expense-decision">
      <input type="hidden" name="id" value={claimId} />
      <label className="block text-sm font-medium">
        {asking === "return" ? "What should they change?" : asking === "reject" ? "Why is it rejected?" : "Note (optional)"}
        <Textarea name="note" required={asking !== null} minLength={asking ? 3 : undefined} rows={2} className="mt-1.5" />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decision" value="approve" formNoValidate disabled={pending}>
          Approve
        </Button>
        <Button
          type={asking === "return" ? "submit" : "button"}
          name="decision"
          value="return"
          variant="outline"
          disabled={pending}
          onClick={() => setAsking("return")}
        >
          {asking === "return" ? "Send back" : "Return for changes"}
        </Button>
        <Button
          type={asking === "reject" ? "submit" : "button"}
          name="decision"
          value="reject"
          variant="ghost"
          className="text-destructive"
          disabled={pending}
          onClick={() => setAsking("reject")}
        >
          {asking === "reject" ? "Confirm reject" : "Reject"}
        </Button>
      </div>
    </form>
  );
}

export function CancelExpenseButton({ claimId }: { claimId: string }) {
  const router = useRouter();
  const [run, pending] = useToastAction(cancelExpenseClaim, idle, () => router.refresh());
  return (
    <form onSubmit={submitKeepingValues(run)}>
      <input type="hidden" name="id" value={claimId} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        {pending ? "Cancelling…" : "Cancel claim"}
      </Button>
    </form>
  );
}

/** Delete a claim made in error: asks for the reason first. */
export function DeleteExpenseButton({ claimId, claimNumber }: { claimId: string; claimNumber: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [run, pending] = useToastAction(deleteExpenseClaim, idle, () => router.push("/expenses"));
  if (!asking) {
    return (
      <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setAsking(true)} data-testid="delete-expense">
        <Trash2 />
        Delete claim
      </Button>
    );
  }
  return (
    <form onSubmit={submitKeepingValues(run)} className="w-full space-y-2 rounded-lg border border-destructive/40 p-3" data-testid="delete-expense-form">
      <input type="hidden" name="id" value={claimId} />
      <label className="block text-sm font-medium">
        Why delete {claimNumber}?
        <Textarea name="reason" required minLength={3} rows={2} className="mt-1.5" placeholder="e.g. Entered twice by mistake" />
        <span className="mt-1 block text-xs font-normal text-muted-foreground">It disappears from every list. The record is kept in the audit trail.</span>
      </label>
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" size="sm" disabled={pending}>
          {pending ? "Deleting…" : "Delete claim"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
