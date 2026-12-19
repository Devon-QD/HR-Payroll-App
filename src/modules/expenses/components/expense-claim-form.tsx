"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { useToastFormAction } from "@/src/lib/use-toast-action";
import { submitExpenseClaim, type ExpenseFormState } from "@/src/modules/expenses/actions/manage-expense-claims";
import type { ExpenseCategoryRow } from "@/src/modules/expenses/data/get-expenses";
import { receiptRequired } from "@/src/modules/expenses/lib/expense-claims";

const idle: ExpenseFormState = { status: "idle", message: "" };
const SELECT = "mt-1.5 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";

export type ClaimDraft = {
  id: string;
  categoryId: string;
  amount: number;
  incurredOn: string;
  description: string;
  hasReceipt: boolean;
};

/** New claim, or a returned claim to change and send again. */
export function ExpenseClaimDrawer({
  categories,
  today,
  draft,
  trigger,
  defaultOpen = false,
}: {
  categories: ExpenseCategoryRow[];
  today: string;
  draft?: ClaimDraft;
  trigger?: React.ReactElement;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const active = categories.filter((c) => c.isActive || c.id === draft?.categoryId);
  const [categoryId, setCategoryId] = useState(draft?.categoryId ?? "");
  const [amount, setAmount] = useState(draft ? draft.amount.toFixed(2) : "");
  const [run, pending] = useToastFormAction(submitExpenseClaim, idle, () => setOpen(false));
  const category = active.find((c) => c.id === categoryId);
  const value = Number(amount);
  const needsReceipt = category ? receiptRequired(category, Number.isFinite(value) ? value : 0) : false;
  const overLimit = Boolean(category && category.limitAmount !== null && value > category.limitAmount);

  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        trigger ?? (
          <Button type="button" data-testid="new-expense-claim">
            <Plus />
            New claim
          </Button>
        )
      }
      title={draft ? "Change and send again" : "New expense claim"}
      description="Your approver approves it, then payroll pays it with your next salary. No tax is taken from it."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form="expense-claim-form" disabled={pending || overLimit}>
            {pending ? "Sending…" : "Send for approval"}
          </Button>
        </>
      }
    >
      {active.length === 0 ? (
        <p className="text-sm text-muted-foreground">HR hasn&apos;t set up any expense categories yet.</p>
      ) : (
        <form id="expense-claim-form" onSubmit={run} className="space-y-4" encType="multipart/form-data">
          {draft ? <input type="hidden" name="claimId" value={draft.id} /> : null}
          <label className="block text-sm font-medium">
            Category
            <select name="categoryId" required className={SELECT} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="" disabled>
                Choose a category
              </option>
              {active.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.limitAmount !== null ? ` (up to ${c.limitAmount.toFixed(2)})` : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Amount
              <Input
                name="amount"
                inputMode="decimal"
                required
                className="mt-1.5"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 0.00"
              />
            </label>
            <label className="block text-sm font-medium">
              Date spent
              <Input type="date" name="incurredOn" required max={today} defaultValue={draft?.incurredOn ?? today} className="mt-1.5" />
            </label>
          </div>
          {overLimit ? (
            <p className="text-sm font-medium text-destructive">
              {category!.name} claims are limited to {category!.limitAmount!.toFixed(2)}.
            </p>
          ) : null}
          <label className="block text-sm font-medium">
            What was it for?
            <Textarea name="description" required minLength={3} rows={2} defaultValue={draft?.description} className="mt-1.5" placeholder="e.g. Fuel for the site visit to Scarborough" />
          </label>
          <label className="block text-sm font-medium">
            Receipt {needsReceipt ? <span className="text-destructive">(required)</span> : <span className="font-normal text-muted-foreground">(optional)</span>}
            <Input
              type="file"
              name="receipt"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="mt-1.5"
              required={needsReceipt && !draft?.hasReceipt}
            />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              Photo or PDF, up to 10 MB.{draft?.hasReceipt ? " Leave empty to keep the receipt already attached." : ""}
            </span>
          </label>
        </form>
      )}
    </Drawer>
  );
}
