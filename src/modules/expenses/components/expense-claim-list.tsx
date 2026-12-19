import Link from "next/link";
import type { ReactNode } from "react";
import { Paperclip } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import type { ExpenseClaimRow } from "@/src/modules/expenses/data/get-expenses";
import { TONE_BADGE_VARIANT } from "@/src/lib/status-tone";
import { EXPENSE_STATUS_LABEL, EXPENSE_STATUS_TONE } from "@/src/modules/expenses/lib/expense-claims";

const BADGE = TONE_BADGE_VARIANT;

/** A compact list of claims; each row opens the claim. */
export function ExpenseClaimList({
  claims,
  showEmployee,
  empty,
  emptyAction,
  testId,
}: {
  claims: ExpenseClaimRow[];
  showEmployee: boolean;
  empty: string;
  /** The next step under the empty message (a link or button). */
  emptyAction?: ReactNode;
  testId?: string;
}) {
  if (!claims.length) {
    if (!emptyAction) return <p className="text-sm text-muted-foreground">{empty}</p>;
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{empty}</p>
        {emptyAction}
      </div>
    );
  }
  return (
    <ul className="divide-y divide-border rounded-lg border border-border" data-testid={testId}>
      {claims.map((claim) => (
        <li key={claim.id}>
          <Link
            href={`/expenses/${claim.id}`}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5 transition-colors hover:bg-muted/50"
          >
            <span className="min-w-0">
              <span className="block text-sm font-medium text-heading">
                {showEmployee ? `${claim.employeeName} · ` : ""}
                {claim.categoryName}
                {claim.hasReceipt ? <Paperclip className="ml-1.5 inline size-3.5 text-muted-foreground" aria-label="Receipt attached" /> : null}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {claim.claimNumber} · {formatDisplayDate(claim.incurredOn)} · {claim.description}
              </span>
            </span>
            <span className="flex items-center gap-3">
              <span className="text-sm font-semibold tabular-nums text-heading">{formatMoney(claim.amount)}</span>
              <Badge variant={BADGE[EXPENSE_STATUS_TONE[claim.status]]}>{EXPENSE_STATUS_LABEL[claim.status]}</Badge>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
