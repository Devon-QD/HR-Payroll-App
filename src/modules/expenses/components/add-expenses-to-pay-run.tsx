"use client";

import { useRouter } from "next/navigation";
import { Receipt } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useToastAction } from "@/src/lib/use-toast-action";
import { addApprovedExpensesToPayRun, type ExpenseFormState } from "@/src/modules/expenses/actions/manage-expense-claims";

const idle: ExpenseFormState = { status: "idle", message: "" };

/** Draft pay run: put approved expense claims on people's payslips. */
export function AddExpensesToPayRunButton({ payRunId, count }: { payRunId: string; count: number }) {
  const router = useRouter();
  const [run, pending] = useToastAction(addApprovedExpensesToPayRun, idle, () => router.refresh());
  return (
    <form action={run}>
      <input type="hidden" name="payRunId" value={payRunId} />
      <Button type="submit" variant="outline" disabled={pending} data-testid="add-expenses-to-pay-run">
        <Receipt />
        {pending ? "Adding…" : `Add approved expenses (${count})`}
      </Button>
    </form>
  );
}
