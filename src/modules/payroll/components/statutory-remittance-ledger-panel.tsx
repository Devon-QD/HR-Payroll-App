"use client";

import { todayIsoDate } from "@/src/lib/today";
import { useActionState, useEffect } from "react";
import { Check, ClipboardList, Landmark } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import {
  markStatutoryRemittancePaidFiled,
  markStatutoryRemittancePrepared,
  type RemittanceLedgerFormState,
} from "@/src/modules/payroll/actions/manage-statutory-remittance-ledger";
import type { StatutoryRemittanceLedger } from "@/src/modules/payroll/data/get-statutory-remittance-ledger";
import {
  remittanceLedgerStatusLabel,
  type RemittanceLedgerEntryView,
} from "@/src/modules/payroll/lib/statutory-remittance-ledger";
import { formatDisplayDate } from "@/src/lib/format";
import { UI_TYPOGRAPHY } from "@/src/config/ui-typography";

const initialState: RemittanceLedgerFormState = {
  status: "idle",
  message: "",
};

function statusBadgeVariant(
  status: RemittanceLedgerEntryView["status"],
): "warning" | "outline" | "success" {
  switch (status) {
    case "PAID_FILED":
      return "success";
    case "PREPARED":
      return "outline";
    default:
      return "warning";
  }
}

function MarkPreparedButton({ entryId }: { entryId: string }) {
  const [state, formAction, pending] = useActionState(
    markStatutoryRemittancePrepared,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success") {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form action={formAction}>
      <input type="hidden" name="entryId" value={entryId} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        <ClipboardList />
        {pending ? "Saving…" : "Mark prepared"}
      </Button>
    </form>
  );
}

function MarkPaidFiledForm({ entry }: { entry: RemittanceLedgerEntryView }) {
  const [state, formAction, pending] = useActionState(
    markStatutoryRemittancePaidFiled,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success") {
      toast.success(state.message);
    }
  }, [state]);

  if (!entry.id) {
    return null;
  }

  return (
    <form action={formAction} className="mt-3 grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
      <input type="hidden" name="entryId" value={entry.id} />
      <label className="grid gap-1 text-xs">
        <span className="text-muted-foreground">
          {entry.filingBody} reference
        </span>
        <Input
          name="reference"
          required
          placeholder="Payment / filing reference"
          defaultValue={entry.reference ?? ""}
        />
      </label>
      <label className="grid gap-1 text-xs">
        <span className="text-muted-foreground">Paid / filed on</span>
        <Input
          type="date"
          name="paidFiledOn"
          defaultValue={
            entry.paidFiledAt
              ? entry.paidFiledAt.slice(0, 10)
              : todayIsoDate()
          }
        />
      </label>
      <div className="flex items-end">
        <Button type="submit" size="sm" disabled={pending}>
          <Check />
          {pending ? "Saving…" : "Mark paid / filed"}
        </Button>
      </div>
      {state.fieldErrors?.reference ? (
        <p className="text-xs text-destructive sm:col-span-3">
          {state.fieldErrors.reference}
        </p>
      ) : null}
    </form>
  );
}

export function StatutoryRemittanceLedgerPanel({
  ledger,
  canManage,
}: {
  ledger: StatutoryRemittanceLedger;
  canManage: boolean;
}) {
  return (
    <section className="mb-10">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Landmark className="size-4 text-muted-foreground" />
          <SectionHeading>Remittance ledger</SectionHeading>
          <Badge variant={ledger.complete ? "success" : "warning"}>
            {ledger.complete ? "Complete" : "In progress"}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          BIR / NIB / Health — due → prepared → paid/filed
        </p>
      </div>

      <div className="divide-y divide-border/60 rounded-lg border border-border/70">
        {ledger.entries.map((entry) => {
          const zeroDue = entry.amountDue <= 0;
          const showPrepared =
            canManage &&
            entry.id &&
            entry.status === "DUE" &&
            !zeroDue;
          const showPaidFiled =
            canManage &&
            entry.id &&
            (entry.status === "DUE" || entry.status === "PREPARED") &&
            !zeroDue;

          return (
            <div key={entry.agency} className="px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">
                      {entry.filingBody}{" "}
                      <span className="font-normal text-muted-foreground">
                        ({entry.agency})
                      </span>
                    </p>
                    <Badge variant={statusBadgeVariant(entry.status)}>
                      {zeroDue && entry.status !== "PAID_FILED"
                        ? "Nothing due"
                        : remittanceLedgerStatusLabel(entry.status)}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {entry.purpose}
                  </p>
                </div>
                <div className="text-right">
                  <p className={UI_TYPOGRAPHY.metaLabel}>Amount due</p>
                  <div className="mt-0.5">
                    <MoneyAmount
                      value={entry.amountDue}
                      currency={entry.currencyCode}
                      size="sm"
                    />
                  </div>
                </div>
              </div>

              {entry.reference || entry.paidFiledAt || entry.preparedAt ? (
                <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {entry.reference ? (
                    <div>
                      <dt className="inline">Ref: </dt>
                      <dd className="inline font-medium text-foreground">
                        {entry.reference}
                      </dd>
                    </div>
                  ) : null}
                  {entry.preparedAt ? (
                    <div>
                      Prepared{" "}
                      {formatDisplayDate(entry.preparedAt.slice(0, 10))}
                    </div>
                  ) : null}
                  {entry.paidFiledAt ? (
                    <div>
                      Paid/filed{" "}
                      {formatDisplayDate(entry.paidFiledAt.slice(0, 10))}
                    </div>
                  ) : null}
                </dl>
              ) : null}

              {showPrepared ? (
                <div className="mt-3">
                  <MarkPreparedButton entryId={entry.id!} />
                </div>
              ) : null}
              {showPaidFiled ? <MarkPaidFiledForm entry={entry} /> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
