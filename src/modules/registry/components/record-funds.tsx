"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDisplayDate } from "@/src/lib/format";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { addExpenditureAction, removeExpenditureAction, type FinanceState } from "@/src/modules/registry/actions/registry-finance-actions";
import { CONTROL, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { REQUISITION_STATUS_LABELS } from "@/src/modules/registry/lib/registry-rules";
import type { FundsSummary } from "@/src/modules/registry/services/registry-finance";
import { todayIsoDate } from "@/src/lib/today";

const IDLE: FinanceState = { status: "idle", message: "" };

function amount(currency: string, value: string) {
  return `${currency} ${Number(value).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function Figure({ label, value, hint, testId, tone }: { label: string; value: string; hint?: string; testId?: string; tone?: "bad" }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`font-mono text-sm font-semibold ${tone === "bad" ? "text-destructive" : ""}`} data-testid={testId}>
        {value}
      </p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function RemoveEntry({ recordId, expenditureId }: { recordId: string; expenditureId: string }) {
  const [open, setOpen] = useState(false);
  const [, action, pending] = useToastAction(removeExpenditureAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  if (!open) {
    return (
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Remove
      </Button>
    );
  }
  return (
    <form onSubmit={submitKeepingValues(action)} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="recordId" value={recordId} />
      <input type="hidden" name="expenditureId" value={expenditureId} />
      <Input name="reason" required minLength={3} aria-label="Why remove this entry" placeholder="Why remove it?" className="h-8 w-48" />
      <Button type="submit" size="sm" variant="destructive" disabled={pending}>
        Remove
      </Button>
    </form>
  );
}

/** Approved amount, commitments and spending of a reference (R4c). */
export function RecordFunds({ recordId, funds, canChange }: { recordId: string; funds: FundsSummary; canChange: boolean }) {
  const [round, setRound] = useState(0);
  const [adding, setAdding] = useState(false);
  const [, action, pending] = useToastAction(addExpenditureAction, IDLE, (result) => {
    if (result.status === "success") {
      setRound((now) => now + 1);
      setAdding(false);
    }
  });
  const c = funds.currency;
  const over = funds.available != null && Number(funds.available) < 0;
  return (
    <div className="space-y-4" data-testid="record-funds">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Approved amount" value={funds.approved ? amount(c, funds.approved) : "Not set"} hint={funds.approved ? undefined : "Set it in the particulars"} />
        <Figure label="Spent" value={amount(c, funds.spent)} hint={`${amount(c, funds.spentReconciled)} reconciled · ${amount(c, funds.spentRecorded)} recorded by hand`} testId="funds-spent" />
        <Figure label="Outstanding commitments" value={amount(c, funds.committed)} hint={Number(funds.pending) > 0 ? `${amount(c, funds.pending)} more awaiting approval` : "Approved requisitions not yet spent"} testId="funds-committed" />
        <Figure label="Available" value={funds.available != null ? amount(c, funds.available) : "—"} tone={over ? "bad" : undefined} hint={over ? "Over the approved amount" : undefined} testId="funds-available" />
      </div>
      <p className={HINT}>
        Figures come from this app: requisitions this reference authorises (link them with “Authorises”) and spending recorded below. Entries marked
        Reconciled were matched to a payment in finance; the rest were recorded by hand.
      </p>
      {funds.requisitions.length > 0 ? (
        <div>
          <h3 className="mb-1 text-sm font-semibold">Requisitions it authorises</h3>
          <ul className="divide-y rounded-lg border text-sm">
            {funds.requisitions.map((row) => (
              <li key={row.recordId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                {row.reference ? (
                  <Link href={`/registry/${row.recordId}`} className="text-primary underline">
                    {row.reference}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">Restricted</span>
                )}
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{row.subject}</span>
                <Badge variant="outline">{REQUISITION_STATUS_LABELS[row.status as keyof typeof REQUISITION_STATUS_LABELS] ?? row.status}</Badge>
                <span className="font-mono text-xs">
                  {amount(c, row.total)}
                  {Number(row.spent) > 0 ? ` · spent ${amount(c, row.spent)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {funds.expenditures.length > 0 ? (
        <div>
          <h3 className="mb-1 text-sm font-semibold">Spending</h3>
          <ul className="divide-y rounded-lg border text-sm" data-testid="funds-expenditures">
            {funds.expenditures.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="w-24 text-muted-foreground">{formatDisplayDate(row.spentOn)}</span>
                <span className="min-w-0 flex-1">
                  {row.description}
                  {row.requisitionReference ? <span className="text-muted-foreground"> · against {row.requisitionReference}</span> : null}
                  {row.paymentReference ? <span className="text-muted-foreground"> · {row.paymentReference}</span> : null}
                </span>
                <Badge variant={row.status === "RECONCILED" ? "info" : "outline"}>{row.status === "RECONCILED" ? "Reconciled" : "Recorded by hand"}</Badge>
                <span className="font-mono text-xs">{amount(c, row.amount)}</span>
                {canChange ? <RemoveEntry recordId={recordId} expenditureId={row.id} /> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {canChange ? (
        adding ? (
          <form key={round} onSubmit={submitKeepingValues(action)} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2" data-testid="add-expenditure">
            <input type="hidden" name="recordId" value={recordId} />
            <label className={LABEL}>
              Amount ({c})
              <Input name="amount" required inputMode="decimal" className="mt-1.5" placeholder="e.g. 1250.00" />
            </label>
            <label className={LABEL}>
              Date spent
              <Input name="spentOn" type="date" required className="mt-1.5" defaultValue={todayIsoDate()} />
            </label>
            <label className={`${LABEL} sm:col-span-2`}>
              What it was spent on
              <Input name="description" required minLength={3} maxLength={300} className="mt-1.5" />
            </label>
            {funds.requisitions.some((row) => row.status === "APPROVED") ? (
              <label className={LABEL}>
                Against a requisition
                <select name="requisitionRecordId" className={CONTROL} defaultValue="">
                  <option value="">None</option>
                  {funds.requisitions
                    .filter((row) => row.status === "APPROVED")
                    .map((row) => (
                      <option key={row.recordId} value={row.recordId}>
                        {row.reference ?? "Restricted requisition"} ({amount(c, row.outstanding)} outstanding)
                      </option>
                    ))}
                </select>
              </label>
            ) : null}
            <label className={LABEL}>
              Payment or voucher reference
              <Input name="paymentReference" maxLength={80} className="mt-1.5" placeholder="e.g. PV/2026/118" />
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="reconciled" />
              Reconciled: matched to this payment in finance
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : "Record spending"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus />
            Record spending
          </Button>
        )
      ) : null}
    </div>
  );
}
