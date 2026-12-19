"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { useToastFormAction } from "@/src/lib/use-toast-action";
import { formatMoney } from "@/src/lib/format";
import { saveExpenseCategory, type ExpenseFormState } from "@/src/modules/expenses/actions/manage-expense-claims";
import type { ExpenseCategoryRow } from "@/src/modules/expenses/data/get-expenses";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

const idle: ExpenseFormState = { status: "idle", message: "" };
const SELECT = "mt-1.5 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";

function receiptRule(value: number | null): string {
  if (value === null) return "Never";
  if (value === 0) return "Always";
  return `Above ${formatMoney(value)}`;
}

function CategoryDrawer({ category }: { category?: ExpenseCategoryRow }) {
  const [open, setOpen] = useState(false);
  const [run, pending] = useToastFormAction(saveExpenseCategory, idle, () => setOpen(false));
  const formId = `expense-category-${category?.id ?? "new"}`;
  const receiptMode = category?.receiptRequiredAbove === null ? "never" : category?.receiptRequiredAbove ? "above" : "always";
  const [mode, setMode] = useState(category ? receiptMode : "always");
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        category ? (
          <Button type="button" variant="ghost" size="sm">
            Edit
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm">
            <Plus />
            Add category
          </Button>
        )
      }
      title={category ? `Edit ${category.name}` : "New expense category"}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={run} className="space-y-4">
        {category ? <input type="hidden" name="id" value={category.id} /> : null}
        <label className="block text-sm font-medium">
          Name
          <Input name="name" required defaultValue={category?.name} className="mt-1.5" placeholder="e.g. Fuel" />
        </label>
        <label className="block text-sm font-medium">
          Limit per claim <span className="font-normal text-muted-foreground">(empty for no limit)</span>
          <Input name="limitAmount" inputMode="decimal" defaultValue={category?.limitAmount?.toFixed(2) ?? ""} className="mt-1.5" />
        </label>
        <label className="block text-sm font-medium">
          Receipt needed
          <select className={SELECT} value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="always">Always</option>
            <option value="above">Above an amount</option>
            <option value="never">Never</option>
          </select>
        </label>
        {mode === "above" ? (
          <label className="block text-sm font-medium">
            Receipt needed above
            <Input name="receiptRequiredAbove" inputMode="decimal" required defaultValue={category?.receiptRequiredAbove?.toFixed(2) ?? ""} className="mt-1.5" />
          </label>
        ) : (
          <input type="hidden" name="receiptRequiredAbove" value={mode === "never" ? "never" : "0"} />
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="hidden" name="isActive" value="off" />
          <input type="checkbox" name="isActive" value="on" defaultChecked={category?.isActive ?? true} className="size-4" />
          Available for new claims
        </label>
      </form>
    </Drawer>
  );
}

export function ExpenseCategories({ categories }: { categories: ExpenseCategoryRow[] }) {
  return (
    <div className="space-y-3" data-testid="expense-categories">
      <div className="flex justify-end">
        <CategoryDrawer />
      </div>
      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">No categories yet. Add the kinds of expense people can claim, such as Fuel, Meals or Supplies.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {categories.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="block text-sm font-medium text-heading">
                  {c.name}
                  {c.isActive ? "" : " · not available"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  Limit {c.limitAmount === null ? "none" : formatMoney(c.limitAmount)} · receipt {receiptRule(c.receiptRequiredAbove).toLowerCase()}
                </span>
              </span>
              <span className="flex items-center gap-1">
                <CategoryDrawer category={c} />
                <RemoveRecordButton kind="expenseCategory" id={c.id} name={c.name} iconOnly />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
