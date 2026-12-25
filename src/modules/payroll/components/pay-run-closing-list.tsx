import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import { CalmCard } from "@/src/components/record/detail";
import { payRunClosingList, type PayRunPayFacts } from "@/src/modules/payroll/lib/pay-run-pay-facts";

/** "Before this run can be closed": what is done and what is left. */
export function PayRunClosingListCard({ status, facts }: { status: string; facts: PayRunPayFacts }) {
  return (
    <CalmCard title="Before this run can be closed">
      <ul data-testid="pay-run-closing-list" className="divide-y divide-border">
        {payRunClosingList(status, facts).map((item) => (
          <li key={item.id} data-done={item.done} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
            <span
              aria-hidden
              className={cn(
                "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2",
                item.done ? "border-success bg-success text-card" : "border-border-strong bg-card",
              )}
            >
              {item.done ? <Check className="size-3" strokeWidth={3} /> : null}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-heading">
                {item.label}
                <span className="sr-only">{item.done ? " (done)" : " (not done)"}</span>
                {item.optional && !item.done ? <span className="font-normal text-muted-foreground"> · not needed to close</span> : null}
              </span>
              <span className="block text-xs text-muted-foreground">{item.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </CalmCard>
  );
}
