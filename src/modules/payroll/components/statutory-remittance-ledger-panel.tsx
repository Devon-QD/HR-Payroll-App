"use client";

import { todayIsoDate } from "@/src/lib/today";
import { useEffect, useState } from "react";
import { Check, ClipboardList, Landmark, Pencil, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyAmount } from "@/src/components/money-amount";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import {
  correctStatutoryRemittancePaidFiled,
  markStatutoryRemittancePaidFiled,
  markStatutoryRemittancePrepared,
  type RemittanceLedgerFormState,
  undoStatutoryRemittancePaidFiled,
} from "@/src/modules/payroll/actions/manage-statutory-remittance-ledger";
import type { StatutoryRemittanceLedger } from "@/src/modules/payroll/data/get-statutory-remittance-ledger";
import {
  remittanceLedgerStatusLabel,
  type RemittanceLedgerEntryView,
} from "@/src/modules/payroll/lib/statutory-remittance-ledger";
import { formatDisplayDate } from "@/src/lib/format";
import { UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import { afterChecks, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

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
  const [state, formAction, pending] = useKeepValuesFormAction(
    markStatutoryRemittancePrepared,
    initialState, { resetOnSuccess: true },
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
    <form onSubmit={formAction}>
      <input type="hidden" name="entryId" value={entryId} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        <ClipboardList />
        {pending ? "Saving…" : "Mark prepared"}
      </Button>
    </form>
  );
}

function MarkPaidFiledForm({ entry }: { entry: RemittanceLedgerEntryView }) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    markStatutoryRemittancePaidFiled,
    initialState, { resetOnSuccess: true },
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
    <form onSubmit={formAction} className="mt-3 grid gap-2 sm:grid-cols-[1fr_9rem_auto]">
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

/** Correct the reference/date of a paid/filed remittance, or undo the mark. */
function CorrectPaidFiledPanel({ entry }: { entry: RemittanceLedgerEntryView }) {
  const [open, setOpen] = useState(false);
  const confirmSubmit = useConfirmSubmit();

  // These forms close on success, so toast from the action result.
  const [correctState, correctAction, correctPending] = useKeepValuesFormAction(
    async (previous: RemittanceLedgerFormState, formData: FormData) => {
      const result = await correctStatutoryRemittancePaidFiled(previous, formData);
      if (result.status === "success") {
        toast.success(result.message);
        setOpen(false);
      } else if (result.status === "error") {
        toast.error(result.message);
      }
      return result;
    },
    initialState, { resetOnSuccess: true },
  );
  const [undoState, undoAction, undoPending] = useKeepValuesFormAction(
    async (previous: RemittanceLedgerFormState, formData: FormData) => {
      const result = await undoStatutoryRemittancePaidFiled(previous, formData);
      if (result.status === "success") {
        toast.success(result.message);
        setOpen(false);
      } else if (result.status === "error") {
        toast.error(result.message);
      }
      return result;
    },
    initialState, { resetOnSuccess: true },
  );

  if (!entry.id) {
    return null;
  }

  if (!open) {
    return (
      <div className="mt-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setOpen(true)}
        >
          <Pencil />
          Correct or undo
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-3 grid gap-4 rounded-md border border-border/70 bg-muted/30 p-3">
      <form onSubmit={correctAction} className="grid gap-2 sm:grid-cols-2">
        <input type="hidden" name="entryId" value={entry.id} />
        <p className="text-sm font-medium sm:col-span-2">Correct the details</p>
        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">
            {entry.filingBody} reference
          </span>
          <Input
            name="reference"
            required
            defaultValue={entry.reference ?? ""}
          />
        </label>
        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">Paid / filed on</span>
          <Input
            type="date"
            name="paidFiledOn"
            required
            defaultValue={
              entry.paidFiledAt ? entry.paidFiledAt.slice(0, 10) : todayIsoDate()
            }
          />
        </label>
        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">Note (optional)</span>
          <Input name="notes" defaultValue={entry.notes ?? ""} />
        </label>
        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">Why are you correcting it?</span>
          <Input
            name="reason"
            required
            placeholder="For example: reference was mistyped"
          />
        </label>
        {correctState.fieldErrors ? (
          <p className="text-xs text-destructive sm:col-span-2">
            {Object.values(correctState.fieldErrors).join(" ")}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" size="sm" disabled={correctPending}>
            <Check />
            {correctPending ? "Saving…" : "Save correction"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
        </div>
      </form>

      <form
        
        onSubmit={afterChecks(confirmSubmit.handler({
          title: `Undo "paid / filed" for ${entry.filingBody}?`,
          description:
            "It goes back to Prepared. The reference is kept so you can mark it paid again later. This is recorded in the audit log.",
          confirmLabel: "Undo paid / filed",
          tone: "destructive",
        }), undoAction)}
        className="grid gap-2 border-t border-border/60 pt-3 sm:grid-cols-[1fr_auto]"
      >
        <input type="hidden" name="entryId" value={entry.id} />
        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">
            Marked paid by mistake? Why are you undoing it?
          </span>
          <Input
            name="reason"
            required
            placeholder="For example: payment was not sent yet"
          />
        </label>
        <div className="flex items-end">
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={undoPending}
          >
            <Undo2 />
            {undoPending ? "Saving…" : "Undo paid / filed"}
          </Button>
        </div>
        {undoState.fieldErrors?.reason ? (
          <p className="text-xs text-destructive sm:col-span-2">
            {undoState.fieldErrors.reason}
          </p>
        ) : null}
      </form>
      {confirmSubmit.dialog}
    </div>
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
              {canManage && entry.id && entry.status === "PAID_FILED" ? (
                <CorrectPaidFiledPanel entry={entry} />
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
