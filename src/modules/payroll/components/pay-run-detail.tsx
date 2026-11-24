"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  CircleCheck,
  CircleDollarSign,
  Ellipsis,
  FileText,
  HeartPulse,
  Landmark,
  Lock,
  Minus,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Undo2,
  UserX,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import {
  HubAttentionStrip,
  HubMetricGrid,
  HubMetricTile,
  HubPanel,
} from "@/src/components/layout/hub-ui";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { payRunStatusBadgeVariant, payslipStatusBadgeVariant } from "@/src/config/ui-colors";
import {
  addPayrollLineItem,
  closePayRun,
  deleteDraftPayRun,
  deletePayrollLineItem,
  excludePayslipFromPayRun,
  postPayRun,
  approveDraftPayRun,
  recalculateDraftPayRun,
  reconcilePayRun,
  reincludePayslipInPayRun,
  type PayRunFormState,
} from "@/src/modules/payroll/actions/manage-pay-run";
import type {
  PayRunDetail,
  PayRunPayslipRow,
} from "@/src/modules/payroll/data/get-pay-runs";
import {
  canApprovePayRun,
  canClosePayRun,
  canDeletePayRun,
  canPostPayRun,
  canRecalculatePayRun,
  canReconcilePayRun,
  isPayRunPosted,
  payRunStatusLabel,
} from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { PAYSLIP_PRINT_ACTION_LABEL } from "@/src/modules/payroll/lib/payslip-print";
import {
  correctionCodeForKind,
  defaultAdjustmentLabel,
  isCorrectionAdjustmentCode,
  isSupplementalPayRunKind,
  salaryAdjustmentDefaults,
  type PayrollAdjustmentKind,
  type SalaryAdjustmentKind,
} from "@/src/modules/payroll/lib/payroll-adjustment-line";
import {
  formatDisplayDate,
  formatDisplayDateTime,
  formatMoney,
} from "@/src/lib/format";

const initialState: PayRunFormState = {
  status: "idle",
  message: "",
};

function formatDate(iso: string | null) {
  return formatDisplayDate(iso, { fallback: "—" });
}

function formatDateTime(iso: string | null) {
  return formatDisplayDateTime(iso, { fallback: "—" });
}

function RecalculatePayRunButton({
  payRunId,
  isApproved,
}: {
  payRunId: string;
  isApproved: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    recalculateDraftPayRun,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form action={formAction}>
      <input type="hidden" name="payRunId" value={payRunId} />
      <Button type="submit" variant="outline" disabled={pending}>
        <RefreshCw />
        {pending
          ? "Calculating…"
          : isApproved
            ? "Unlock & calculate all"
            : "Calculate all"}
      </Button>
    </form>
  );
}

function ApprovePayRunButton({
  payRunId,
  varianceFlagCount,
}: {
  payRunId: string;
  varianceFlagCount: number;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(
    approveDraftPayRun,
    initialState,
  );
  const noteRequired = varianceFlagCount > 0;

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
      setOpen(false);
    }
  }, [state]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        type="button"
        variant="success"
        onClick={() => setOpen(true)}
      >
        <CircleCheck />
        Approve paysheet
      </Button>
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>Approve and lock this paysheet?</DialogTitle>
          <DialogDescription>
            {noteRequired ? (
              <>
                Approving recalculates every included employee, saves the draft
                paysheet, then locks it for posting. This run has{" "}
                {varianceFlagCount} net-pay exception
                {varianceFlagCount === 1 ? "" : "s"} requiring explanation (see
                Exceptions below). Add a note before approving. A different
                payroll officer must post this run.
              </>
            ) : (
              <>
                Approving recalculates every included employee, saves the draft
                paysheet, then locks figures and membership for posting. Use
                Unlock &amp; calculate all if you need to revise afterward. A
                different payroll officer must post this run.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          action={formAction}
          className="flex flex-col gap-3"
        >
          <input type="hidden" name="payRunId" value={payRunId} />
          <label className="grid gap-1.5 text-xs" htmlFor="approvalNote">
            <span className="text-muted-foreground">
              Approval note{noteRequired ? " (required)" : " (optional)"}
            </span>
            <Textarea
              id="approvalNote"
              name="approvalNote"
              rows={3}
              required={noteRequired}
              placeholder={
                noteRequired
                  ? "Explain the flagged net-pay variance(s) before approving."
                  : "Optional note for the approval audit trail."
              }
            />
          </label>
          {state.status === "error" ? (
            <p className="text-xs text-destructive">{state.message}</p>
          ) : null}
          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" disabled={pending} />}
            >
              Cancel
            </DialogClose>
            <Button type="submit" variant="success" disabled={pending}>
              <CircleCheck />
              {pending ? "Calculating & approving…" : "Approve paysheet"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeletePayRunButton({
  payRunId,
  runNumber,
  periodName,
  status,
}: {
  payRunId: string;
  runNumber: string;
  periodName: string;
  status: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(
    deleteDraftPayRun,
    initialState,
  );
  const statusLabel = payRunStatusLabel(status);
  const isFrozen = isPayRunPosted(status);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
      setOpen(false);
    }
  }, [state]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        type="button"
        variant="destructive"
        onClick={() => setOpen(true)}
      >
        <Trash2 />
        Delete{isFrozen ? "" : status === "DRAFT" ? " draft" : ""}
      </Button>
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>
            Delete {statusLabel.toLowerCase()} pay run?
          </DialogTitle>
          <DialogDescription>
            This permanently removes pay run{" "}
            <span className="font-medium text-foreground">{runNumber}</span>{" "}
            ({statusLabel}) for {periodName}, including payslips
            {isFrozen
              ? ", payment batches, and disbursement records"
              : " (excluded employees included)"}
            . The period will be freed when no other runs remain so you can
            create a new run for the same month.
            {isFrozen ? (
              <>
                {" "}
                Use this only while testing — posted history cannot be
                recovered.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        {state.status === "error" ? (
          <div
            role="alert"
            className="border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
          >
            {state.message}
          </div>
        ) : null}
        <DialogFooter>
          <DialogClose
            render={<Button type="button" variant="outline" disabled={pending} />}
          >
            Cancel
          </DialogClose>
          <form action={formAction}>
            <input type="hidden" name="payRunId" value={payRunId} />
            <Button type="submit" variant="destructive" disabled={pending}>
              <Trash2 />
              {pending ? "Deleting…" : "Delete pay run"}
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReconcilePayRunButton({ payRunId }: { payRunId: string }) {
  const [state, formAction, pending] = useActionState(
    reconcilePayRun,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form action={formAction}>
      <input type="hidden" name="payRunId" value={payRunId} />
      <Button type="submit" variant="success" disabled={pending}>
        <ShieldCheck />
        {pending ? "Reconciling…" : "Mark reconciled"}
      </Button>
    </form>
  );
}

function ClosePayRunButton({ payRunId }: { payRunId: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(
    closePayRun,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
      setOpen(false);
    }
  }, [state]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="warning" onClick={() => setOpen(true)}>
        <Archive />
        Close run
      </Button>
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>Close this pay run?</DialogTitle>
          <DialogDescription>
            Closing is terminal — no further payment or reopen is possible
            without creating a new correction or off-cycle run.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose
            render={<Button type="button" variant="outline" disabled={pending} />}
          >
            Cancel
          </DialogClose>
          <form action={formAction}>
            <input type="hidden" name="payRunId" value={payRunId} />
            <Button type="submit" variant="warning" disabled={pending}>
              <Archive />
              {pending ? "Closing…" : "Close run"}
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ExcludePayslipControls({
  runId,
  slip,
}: {
  runId: string;
  slip: PayRunPayslipRow;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(
    excludePayslipFromPayRun,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success") {
      toast.success(state.message);
      setOpen(false);
    }
  }, [state]);

  if (!open) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
      >
        <UserX />
        Exclude
      </Button>
    );
  }

  return (
    <form
      action={formAction}
      className="flex w-full min-w-[16rem] flex-col gap-2 md:col-span-full"
    >
      <input type="hidden" name="payRunId" value={runId} />
      <input type="hidden" name="payslipId" value={slip.id} />
      <label
        className="text-xs text-muted-foreground"
        htmlFor={`reason-${slip.id}`}
      >
        Exclusion reason (required)
      </label>
      <Textarea
        id={`reason-${slip.id}`}
        name="exclusionReason"
        rows={2}
        required
        placeholder="Why is this employee excluded from this pay run?"
        aria-invalid={Boolean(state.fieldErrors?.exclusionReason)}
      />
      {state.fieldErrors?.exclusionReason ? (
        <p className="text-xs text-destructive">
          {state.fieldErrors.exclusionReason}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          <UserX />
          {pending ? "Excluding…" : "Confirm exclude"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ReincludePayslipButton({
  runId,
  slip,
}: {
  runId: string;
  slip: PayRunPayslipRow;
}) {
  const [state, formAction, pending] = useActionState(
    reincludePayslipInPayRun,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form action={formAction}>
      <input type="hidden" name="payRunId" value={runId} />
      <input type="hidden" name="payslipId" value={slip.id} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        <Undo2 />
        {pending ? "Re-including…" : "Re-include"}
      </Button>
    </form>
  );
}

function RemoveLineItemButton({
  payRunId,
  lineItemId,
}: {
  payRunId: string;
  lineItemId: string;
}) {
  const [state, formAction, pending] = useActionState(
    deletePayrollLineItem,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form action={formAction}>
      <input type="hidden" name="payRunId" value={payRunId} />
      <input type="hidden" name="lineItemId" value={lineItemId} />
      <Button type="submit" size="sm" variant="ghost" disabled={pending}>
        <Trash2 />
        Remove
      </Button>
    </form>
  );
}

function LineItemRow({
  runId,
  line,
  canEdit,
}: {
  runId: string;
  line: PayRunPayslipRow["lineItems"][number];
  canEdit: boolean;
}) {
  const isAdjustment = isCorrectionAdjustmentCode(line.code);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {line.isAutoDelta ? (
            <Badge variant="outline">Auto delta</Badge>
          ) : isAdjustment ? (
            <Badge variant="outline">Adjustment</Badge>
          ) : null}
          <span className="font-medium text-foreground">{line.label}</span>
        </div>
        <p className="mt-0.5 text-muted-foreground">
          {line.lineType.toLowerCase()} · {line.amount}
          {line.isTaxable ? " · taxable" : ""}
          {line.notes && !line.isAutoDelta ? ` · ${line.notes}` : ""}
          {line.isAutoDelta
            ? " · refreshed when you calculate all from source vs current preview"
            : ""}
        </p>
      </div>
      {canEdit && !line.isAutoDelta ? (
        <RemoveLineItemButton payRunId={runId} lineItemId={line.id} />
      ) : null}
    </div>
  );
}

function AddAdjustmentPanel({
  runId,
  slip,
  currency,
}: {
  runId: string;
  slip: PayRunPayslipRow;
  currency: string;
}) {
  const [kind, setKind] = useState<PayrollAdjustmentKind>("EARNING");
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, pending] = useActionState(
    addPayrollLineItem,
    initialState,
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(
        state.fieldErrors?.notes ||
          state.fieldErrors?.amount ||
          state.message,
      );
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
      setFormKey((key) => key + 1);
      setKind("EARNING");
    }
  }, [state]);

  return (
    <div className="space-y-3 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Add adjustment
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Adds a one-off amount on this run. The original posted payslip is not
          changed.
        </p>
      </div>

      <form
        key={formKey}
        action={formAction}
        className="grid gap-2 md:grid-cols-6"
      >
        <input type="hidden" name="payRunId" value={runId} />
        <input type="hidden" name="payslipId" value={slip.id} />
        <input type="hidden" name="lineType" value={kind} />
        <input type="hidden" name="code" value={correctionCodeForKind(kind)} />
        <input type="hidden" name="label" value={defaultAdjustmentLabel(kind)} />

        <fieldset className="grid gap-1 text-xs md:col-span-2">
          <legend className="text-muted-foreground">Type</legend>
          <div className="flex h-9 flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="adjustmentKind"
                checked={kind === "EARNING"}
                onChange={() => setKind("EARNING")}
              />
              Earning (pay more)
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="adjustmentKind"
                checked={kind === "DEDUCTION"}
                onChange={() => setKind("DEDUCTION")}
              />
              Deduction (recover)
            </label>
          </div>
          {state.fieldErrors?.lineType ? (
            <p className="text-destructive">{state.fieldErrors.lineType}</p>
          ) : null}
        </fieldset>

        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">Amount ({currency})</span>
          <input
            name="amount"
            type="number"
            step="0.01"
            min="0.01"
            className="h-9 rounded-md border border-input bg-background px-2"
            placeholder="0.00"
            required
            aria-invalid={Boolean(state.fieldErrors?.amount)}
          />
          {state.fieldErrors?.amount ? (
            <p className="text-destructive">{state.fieldErrors.amount}</p>
          ) : null}
        </label>

        <label className="grid gap-1 text-xs md:col-span-2">
          <span className="text-muted-foreground">Reason</span>
          <input
            name="notes"
            className="h-9 rounded-md border border-input bg-background px-2"
            placeholder="Why is this adjustment needed?"
            required
            aria-invalid={Boolean(state.fieldErrors?.notes)}
          />
          {state.fieldErrors?.notes ? (
            <p className="text-destructive">{state.fieldErrors.notes}</p>
          ) : null}
        </label>

        {kind === "EARNING" ? (
          <label className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
            <input name="isTaxable" type="checkbox" defaultChecked />
            Taxable earning
          </label>
        ) : (
          <div className="hidden md:block" aria-hidden />
        )}

        <div className="flex items-end md:col-span-6">
          <Button type="submit" size="sm" disabled={pending}>
            <Plus />
            {pending ? "Adding…" : "Add adjustment"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function SalaryAdjustmentPanel({
  runId,
  slip,
  currency,
}: {
  runId: string;
  slip: PayRunPayslipRow;
  currency: string;
}) {
  const [kind, setKind] = useState<SalaryAdjustmentKind>("OVERPAYMENT_RECOVERY");
  const [amount, setAmount] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, pending] = useActionState(
    addPayrollLineItem,
    initialState,
  );
  const defaults = salaryAdjustmentDefaults(kind);
  const parsedAmount = Number(amount);
  const signedAmount =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? parsedAmount * defaults.amountSign
      : "";

  useEffect(() => {
    if (state.status === "error") {
      toast.error(
        state.fieldErrors?.notes ||
          state.fieldErrors?.amount ||
          state.message,
      );
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
      setFormKey((key) => key + 1);
      setAmount("");
      setKind("OVERPAYMENT_RECOVERY");
    }
  }, [state]);

  return (
    <div className="space-y-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Salary / overpayment adjustment
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Use when a past overpayment must be recovered, or this period’s salary
          should be reduced. Does not change the employment contract — only this
          draft paysheet. Recalculate after adding if totals look stale.
        </p>
      </div>

      <form
        key={formKey}
        action={formAction}
        className="grid gap-2 md:grid-cols-6"
      >
        <input type="hidden" name="payRunId" value={runId} />
        <input type="hidden" name="payslipId" value={slip.id} />
        <input type="hidden" name="lineType" value={defaults.lineType} />
        <input type="hidden" name="code" value={defaults.code} />
        <input type="hidden" name="label" value={defaults.label} />
        <input type="hidden" name="amount" value={signedAmount} />
        {defaults.isTaxable ? (
          <input type="hidden" name="isTaxable" value="on" />
        ) : null}

        <fieldset className="grid gap-2 text-xs md:col-span-3">
          <legend className="text-muted-foreground">Adjustment type</legend>
          <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border/70 bg-background/80 p-2 has-[:checked]:border-foreground/40">
            <input
              type="radio"
              className="mt-0.5"
              checked={kind === "OVERPAYMENT_RECOVERY"}
              onChange={() => setKind("OVERPAYMENT_RECOVERY")}
            />
            <span>
              <span className="font-medium text-foreground">
                Recover overpayment
              </span>
              <span className="mt-0.5 block text-muted-foreground">
                Deducts from net pay this period (gross / salary line unchanged).
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border/70 bg-background/80 p-2 has-[:checked]:border-foreground/40">
            <input
              type="radio"
              className="mt-0.5"
              checked={kind === "SALARY_REDUCTION"}
              onChange={() => setKind("SALARY_REDUCTION")}
            />
            <span>
              <span className="font-medium text-foreground">
                Reduce this period’s salary
              </span>
              <span className="mt-0.5 block text-muted-foreground">
                Lowers taxable gross for this month (affects PAYE / NIS base).
              </span>
            </span>
          </label>
        </fieldset>

        <label className="grid gap-1 text-xs">
          <span className="text-muted-foreground">
            Amount to {kind === "SALARY_REDUCTION" ? "reduce" : "recover"} (
            {currency})
          </span>
          <input
            type="number"
            step="0.01"
            min="0.01"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="h-9 rounded-md border border-input bg-background px-2"
            placeholder="0.00"
            required
            aria-invalid={Boolean(state.fieldErrors?.amount)}
          />
          {state.fieldErrors?.amount ? (
            <p className="text-destructive">{state.fieldErrors.amount}</p>
          ) : null}
        </label>

        <label className="grid gap-1 text-xs md:col-span-2">
          <span className="text-muted-foreground">Reason (required)</span>
          <input
            name="notes"
            className="h-9 rounded-md border border-input bg-background px-2"
            placeholder="e.g. July overpayment of basic salary"
            required
            aria-invalid={Boolean(state.fieldErrors?.notes)}
          />
          {state.fieldErrors?.notes ? (
            <p className="text-destructive">{state.fieldErrors.notes}</p>
          ) : null}
        </label>

        <div className="flex items-end md:col-span-6">
          <Button
            type="submit"
            size="sm"
            disabled={pending || signedAmount === ""}
          >
            <Plus />
            {pending ? "Adding…" : "Add salary adjustment"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function AdvancedLineItemsForm({
  runId,
  slip,
  includeCorrectionCodes,
}: {
  runId: string;
  slip: PayRunPayslipRow;
  includeCorrectionCodes: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    addPayrollLineItem,
    initialState,
  );
  const [formKey, setFormKey] = useState(0);
  const [lineType, setLineType] = useState<"EARNING" | "DEDUCTION">("DEDUCTION");
  const [code, setCode] = useState(
    includeCorrectionCodes ? "CORRECTION_DEDUCTION" : "OTHER_DEDUCTION",
  );
  const [label, setLabel] = useState("");

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
      setFormKey((key) => key + 1);
      setLineType("DEDUCTION");
      setCode(
        includeCorrectionCodes ? "CORRECTION_DEDUCTION" : "OTHER_DEDUCTION",
      );
      setLabel("");
    }
  }, [state, includeCorrectionCodes]);

  function applyStatutoryCatchUpPreset(
    statutoryLabel: "NIS (employee)" | "PAYE (income tax)",
  ) {
    setLineType("DEDUCTION");
    setCode(
      includeCorrectionCodes ? "CORRECTION_DEDUCTION" : "OTHER_DEDUCTION",
    );
    setLabel(statutoryLabel);
  }

  return (
    <form
      key={formKey}
      action={formAction}
      className="grid gap-2 md:grid-cols-6"
    >
      <input type="hidden" name="payRunId" value={runId} />
      <input type="hidden" name="payslipId" value={slip.id} />
      <div className="md:col-span-6 flex flex-wrap items-center gap-2">
        <p className="text-xs text-muted-foreground">
          Prior-month NIS/PAYE catch-up — use exact labels (positive = recover,
          negative = refund):
        </p>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => applyStatutoryCatchUpPreset("NIS (employee)")}
        >
          NIS catch-up
        </Button>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => applyStatutoryCatchUpPreset("PAYE (income tax)")}
        >
          PAYE catch-up
        </Button>
      </div>
      <label className="grid gap-1 text-xs">
        <span className="text-muted-foreground">Type</span>
        <select
          name="lineType"
          className="h-9 rounded-md border border-input bg-background px-2"
          value={lineType}
          onChange={(event) =>
            setLineType(event.target.value as "EARNING" | "DEDUCTION")
          }
        >
          <option value="EARNING">Earning</option>
          <option value="DEDUCTION">Deduction</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs">
        <span className="text-muted-foreground">Code</span>
        <select
          name="code"
          className="h-9 rounded-md border border-input bg-background px-2"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        >
          {includeCorrectionCodes ? (
            <>
              <option value="CORRECTION_EARNING">Correction earning</option>
              <option value="CORRECTION_DEDUCTION">Correction deduction</option>
            </>
          ) : null}
          <option value="OVERTIME">Overtime</option>
          <option value="BONUS">Bonus</option>
          <option value="COMMISSION">Commission</option>
          <option value="OTHER_EARNING">Other earning</option>
          <option value="GRATUITY">Contract gratuity</option>
          <option value="OTHER_DEDUCTION">Other deduction</option>
          <option value="GRATUITY_TAX">Gratuity tax</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs md:col-span-2">
        <span className="text-muted-foreground">Label</span>
        <input
          name="label"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          className="h-9 rounded-md border border-input bg-background px-2"
          placeholder="e.g. July overtime"
          required
        />
      </label>
      <label className="grid gap-1 text-xs">
        <span className="text-muted-foreground">Amount</span>
        <input
          name="amount"
          type="number"
          step="0.01"
          className="h-9 rounded-md border border-input bg-background px-2"
          placeholder="0.00"
          required
        />
      </label>
      <label className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
        <input name="isTaxable" type="checkbox" defaultChecked />
        Taxable earning
      </label>
      <label className="grid gap-1 text-xs md:col-span-5">
        <span className="text-muted-foreground">Notes</span>
        <input
          name="notes"
          className="h-9 rounded-md border border-input bg-background px-2"
          placeholder={
            includeCorrectionCodes
              ? "Required for correction codes"
              : "Optional audit note"
          }
        />
      </label>
      <div className="flex items-end">
        <Button type="submit" size="sm" disabled={pending}>
          <Plus />
          {pending ? "Adding…" : "Add line"}
        </Button>
      </div>
    </form>
  );
}

function PayrollLineItemsEditor({
  runId,
  slip,
  canEdit,
  runKind,
  currency,
}: {
  runId: string;
  slip: PayRunPayslipRow;
  canEdit: boolean;
  runKind: PayRunDetail["runKind"];
  currency: string;
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const isSupplemental = isSupplementalPayRunKind(runKind);
  const adjustmentLines = slip.lineItems.filter((line) =>
    isCorrectionAdjustmentCode(line.code),
  );
  const otherLines = slip.lineItems.filter(
    (line) => !isCorrectionAdjustmentCode(line.code),
  );

  if (slip.lineItems.length === 0 && !canEdit) {
    return null;
  }

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-border/70 bg-muted/15 p-3 md:col-span-full">
      {adjustmentLines.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Adjustments
          </p>
          {adjustmentLines.map((line) => (
            <LineItemRow
              key={line.id}
              runId={runId}
              line={line}
              canEdit={canEdit}
            />
          ))}
        </div>
      ) : null}

      {otherLines.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {isSupplemental ? "Other line items" : "Run line items"}
          </p>
          {otherLines.map((line) => (
            <LineItemRow
              key={line.id}
              runId={runId}
              line={line}
              canEdit={canEdit}
            />
          ))}
        </div>
      ) : null}

      {canEdit && isSupplemental ? (
        <AddAdjustmentPanel runId={runId} slip={slip} currency={currency} />
      ) : null}

      {canEdit && !isSupplemental ? (
        <SalaryAdjustmentPanel runId={runId} slip={slip} currency={currency} />
      ) : null}

      {canEdit ? (
        isSupplemental ? (
          <div className="space-y-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowAdvanced((open) => !open)}
            >
              <Plus />
              {showAdvanced
                ? "Hide other line types"
                : "Add overtime, bonus, or other line"}
            </Button>
            {showAdvanced ? (
              <AdvancedLineItemsForm
                runId={runId}
                slip={slip}
                includeCorrectionCodes={false}
              />
            ) : null}
          </div>
        ) : (
          <div className="space-y-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowAdvanced((open) => !open)}
            >
              <Plus />
              {showAdvanced
                ? "Hide other line types"
                : "Add overtime, bonus, or other line"}
            </Button>
            {showAdvanced ? (
              <AdvancedLineItemsForm
                runId={runId}
                slip={slip}
                includeCorrectionCodes
              />
            ) : null}
          </div>
        )
      ) : null}
    </div>
  );
}

function CorrectionDeltaPanel({
  comparison,
  runKind,
}: {
  comparison: NonNullable<PayRunPayslipRow["comparison"]>;
  runKind: PayRunDetail["runKind"];
}) {
  const netToneClass =
    comparison.netDirection === "increase"
      ? "text-emerald-600 dark:text-emerald-400"
      : comparison.netDirection === "decrease"
        ? "text-destructive"
        : "text-muted-foreground";

  const correctedLabel =
    runKind === "CORRECTION" ? "Corrected (implied)" : "This run";
  const deltaLabel =
    runKind === "CORRECTION" ? "Delta payment" : "Difference";

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 md:col-span-full">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Correction delta vs {comparison.sourceLabel}
      </p>
      <div className="grid grid-cols-[7.5rem_1fr_1fr_1fr] gap-x-3 gap-y-1 text-xs">
        <span className="text-muted-foreground" />
        <span className="text-muted-foreground">Gross</span>
        <span className="text-muted-foreground">Deductions</span>
        <span className="text-muted-foreground">Net</span>

        <span className="text-muted-foreground">Original</span>
        <span>{comparison.original.grossPay}</span>
        <span>{comparison.original.totalDeductions}</span>
        <span>{comparison.original.netPay}</span>

        <span className="text-muted-foreground">{correctedLabel}</span>
        <span>{comparison.correction.grossPay}</span>
        <span>{comparison.correction.totalDeductions}</span>
        <span>{comparison.correction.netPay}</span>

        <span className="font-medium text-foreground">{deltaLabel}</span>
        <span className="font-medium">{comparison.delta.grossPay}</span>
        <span className="font-medium">{comparison.delta.totalDeductions}</span>
        <span className={`font-medium ${netToneClass}`}>
          {comparison.delta.netPay}
        </span>
      </div>

      {comparison.lineDeltas.length > 0 ? (
        <div className="space-y-1 border-t border-amber-500/30 pt-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Line-level deltas
          </p>
          <ul className="space-y-1 text-xs">
            {comparison.lineDeltas.map((line) => {
              const tone =
                line.direction === "increase"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : line.direction === "decrease"
                    ? "text-destructive"
                    : "text-muted-foreground";
              return (
                <li
                  key={`${line.lineType}-${line.label}`}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="text-muted-foreground">
                    {line.label}
                    <span className="ml-1 text-[0.65rem] uppercase tracking-wide">
                      ({line.lineType === "EARNING" ? "earning" : "deduction"})
                    </span>
                  </span>
                  <span className={`font-medium tabular-nums ${tone}`}>
                    {line.amount}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : runKind === "CORRECTION" ? (
        <p className="border-t border-amber-500/30 pt-2 text-xs text-muted-foreground">
          No category differences vs the source run — nothing auto-suggested.
        </p>
      ) : null}
    </div>
  );
}

export function PayRunPayslipRow({
  runId,
  slip,
  canEdit,
  isPosted,
  runKind,
  currency,
}: {
  runId: string;
  slip: PayRunPayslipRow;
  canEdit: boolean;
  isPosted: boolean;
  runKind: PayRunDetail["runKind"];
  currency: string;
}) {
  return (
    <div className="grid gap-3 py-4 md:grid-cols-[1fr_8rem_8rem_8rem_auto]">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{slip.employeeName}</p>
          <Badge variant="outline">{slip.employeeNumber}</Badge>
          {slip.isExcluded ? (
            <Badge variant={payslipStatusBadgeVariant("EXCLUDED")}>
              Excluded
            </Badge>
          ) : null}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {[slip.jobTitle, slip.departmentName].filter(Boolean).join(" · ") ||
            "—"}
        </p>
        {!slip.isExcluded && slip.payrollWarnings.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {slip.payrollWarnings.map((warning) => (
              <Badge key={warning} variant="warning">
                {warning}
              </Badge>
            ))}
          </div>
        ) : null}
        {slip.isExcluded ? (
          <div className="mt-2 space-y-1 text-xs text-muted-foreground">
            <p>
              <span className="font-medium text-foreground">Reason:</span>{" "}
              {slip.exclusionReason || "—"}
            </p>
            <p>
              {slip.excludedByName
                ? `Excluded by ${slip.excludedByName}`
                : "Excluded"}
              {slip.excludedAt ? ` · ${formatDateTime(slip.excludedAt)}` : ""}
            </p>
          </div>
        ) : null}
      </div>
      {!slip.isExcluded ? (
        <>
          <div>
            <p className="text-xs text-muted-foreground">Gross</p>
            <p className="text-sm font-medium">{slip.grossPay}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Deductions</p>
            <p className="text-sm font-medium">{slip.totalDeductions}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Net</p>
            <p className="text-sm font-medium">{slip.netPay}</p>
          </div>
        </>
      ) : (
        <div className="md:col-span-3">
          <p className="text-xs text-muted-foreground">
            Not included in run totals or posted payslips.
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 md:justify-end">
        {!slip.isExcluded ? (
          <>
            <Button
              nativeButton={false}
              size="sm"
              variant="outline"
              render={<Link href={slip.viewHref} />}
            >
              <FileText />
              View
            </Button>
            <Button
              nativeButton={false}
              size="sm"
              variant="outline"
              render={<Link href={slip.printHref} target="_blank" />}
            >
              <Printer />
              {PAYSLIP_PRINT_ACTION_LABEL}
            </Button>
            {canEdit ? (
              <ExcludePayslipControls runId={runId} slip={slip} />
            ) : null}
          </>
        ) : canEdit ? (
          <ReincludePayslipButton runId={runId} slip={slip} />
        ) : null}
      </div>
      {!slip.isExcluded && slip.comparison ? (
        <CorrectionDeltaPanel
          comparison={slip.comparison}
          runKind={runKind}
        />
      ) : null}
      {!slip.isExcluded ? (
        <PayrollLineItemsEditor
          runId={runId}
          slip={slip}
          canEdit={canEdit}
          runKind={runKind}
          currency={currency}
        />
      ) : null}
    </div>
  );
}

function reasonLabel(reason: PayRunDetail["varianceFlags"][number]["reason"]) {
  switch (reason) {
    case "NEW":
      return "New pay";
    case "ABSOLUTE":
      return "Large change";
    case "RELATIVE":
      return "Large % change";
    default:
      return reason;
  }
}

function ExceptionsPanel({
  flags,
  currency,
}: {
  flags: PayRunDetail["varianceFlags"];
  currency: string;
}) {
  if (flags.length === 0) {
    return null;
  }

  return (
    <section className="mt-10">
      <div className="mb-4 flex items-center gap-2">
        <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
        <SectionHeading>
          Exceptions ({flags.length})
        </SectionHeading>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        Net pay changed materially vs this employee&apos;s last posted period.
        Review before approving — add context in the approval note.
      </p>
      <div className="divide-y divide-border/70 rounded-lg border border-amber-500/40 bg-amber-500/5">
        {flags.map((flag) => (
          <div
            key={flag.employeeId}
            className="grid gap-2 px-4 py-3 text-sm md:grid-cols-[1fr_7rem_7rem_7rem_auto]"
          >
            <p className="font-medium">{flag.employeeName}</p>
            <div>
              <p className="text-xs text-muted-foreground">Prior net</p>
              <p className="tabular-nums">
                {formatMoney(flag.priorNet, { currency })}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Current net</p>
              <p className="tabular-nums">
                {formatMoney(flag.currentNet, { currency })}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Delta</p>
              <p className="tabular-nums font-medium">
                {flag.deltaNet >= 0 ? "+" : ""}
                {formatMoney(flag.deltaNet, { currency })}
              </p>
            </div>
            <div className="flex items-center md:justify-end">
              <Badge variant="warning">{reasonLabel(flag.reason)}</Badge>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function PayRunDetailView({
  run,
  canManage,
  paymentSummary = null,
}: {
  run: PayRunDetail;
  canManage: boolean;
  paymentSummary?: {
    prepared: boolean;
    paymentCount: number;
    readyCount: number;
    batchCount: number;
    latestBatchStatus: string | null;
  } | null;
}) {
  const [postState, postAction, postPending] = useActionState(
    postPayRun,
    initialState,
  );

  useEffect(() => {
    if (postState.status === "error") {
      toast.error(postState.message);
    }
  }, [postState]);

  const isPosted = isPayRunPosted(run.status);
  const isApproved = run.status === "APPROVED";
  const isSupplemental = isSupplementalPayRunKind(run.runKind);
  const unexplainedVarianceCount = run.varianceFlags.length;
  const kindSuffix =
    run.runKind === "CORRECTION"
      ? " · Correction"
      : run.runKind === "OFF_CYCLE"
        ? " · Off-cycle"
        : "";
  const groupSuffix = run.payeeGroupLabel ? ` · ${run.payeeGroupLabel}` : "";
  const employeeSummary =
    run.excludedCount > 0
      ? `${run.period.name}${kindSuffix}${groupSuffix} · ${run.employeeCount} included · ${run.excludedCount} excluded`
      : `${run.period.name}${kindSuffix}${groupSuffix} · ${run.employeeCount} people`;

  return (
    <>
      <PageHeader
        title={`Pay run ${run.runNumber}`}
        description={employeeSummary}
        backHref="/payroll/runs"
        backLabel="Pay runs"
        actions={
          <PageActionsEnd>
            {isPosted ? (
              <>
                <Button
                  nativeButton={false}
                  render={<Link href={`/payroll/runs/${run.id}/payments`} />}
                >
                  <Wallet />
                  {paymentSummary?.prepared
                    ? `Payments (${paymentSummary.readyCount}/${paymentSummary.paymentCount})`
                    : "Prepare payments"}
                </Button>
                {paymentSummary?.prepared ? (
                  <Button
                    nativeButton={false}
                    variant="outline"
                    render={<Link href={`/payroll/runs/${run.id}/ach`} />}
                  >
                    <Landmark />
                    FCB ACH file
                  </Button>
                ) : null}
                {canManage ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button type="button" variant="outline" size="icon" />
                      }
                    >
                      <Ellipsis />
                      <span className="sr-only">More actions</span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-48">
                      <DropdownMenuItem
                        render={
                          <Link href={`/payroll/runs/${run.id}/gl-export`} />
                        }
                      >
                        <FileText />
                        GL CSV
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        render={
                          <Link href={`/payroll/runs/${run.id}/supplemental`} />
                        }
                      >
                        Correction / off-cycle
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
                {canManage && canReconcilePayRun(run.status) ? (
                  <ReconcilePayRunButton payRunId={run.id} />
                ) : null}
                {canManage && canClosePayRun(run.status) ? (
                  <ClosePayRunButton payRunId={run.id} />
                ) : null}
                {canManage && canDeletePayRun(run.status) ? (
                  <DeletePayRunButton
                    payRunId={run.id}
                    runNumber={run.runNumber}
                    periodName={run.period.name}
                    status={run.status}
                  />
                ) : null}
              </>
            ) : null}
            {canManage && !isPosted ? (
              <>
                {canRecalculatePayRun(run.status) ? (
                  <RecalculatePayRunButton
                    payRunId={run.id}
                    isApproved={isApproved}
                  />
                ) : null}
                {canApprovePayRun(run.status) ? (
                  <ApprovePayRunButton
                    payRunId={run.id}
                    varianceFlagCount={unexplainedVarianceCount}
                  />
                ) : null}
                {canDeletePayRun(run.status) ? (
                  <DeletePayRunButton
                    payRunId={run.id}
                    runNumber={run.runNumber}
                    periodName={run.period.name}
                    status={run.status}
                  />
                ) : null}
                <form action={postAction}>
                  <input type="hidden" name="payRunId" value={run.id} />
                  <Button
                    type="submit"
                    variant="success"
                    disabled={postPending || !canPostPayRun(run.status)}
                  >
                    <Lock />
                    {postPending
                      ? "Posting…"
                      : isApproved
                        ? "Post paysheet"
                        : "Post (approve first)"}
                  </Button>
                </form>
              </>
            ) : null}
          </PageActionsEnd>
        }
      />

      {postState.status === "error" ? (
        <div
          role="alert"
          className="mb-4 whitespace-pre-line border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive"
        >
          {postState.message}
        </div>
      ) : null}

      <HubMetricGrid columns={7}>
        <HubMetricTile
          label="Status"
          icon={isPosted ? CircleCheck : CircleDollarSign}
          tone={isPosted ? "success" : "warning"}
          value={
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={payRunStatusBadgeVariant(run.status)}>
                {isPosted ? (
                  <>
                    <CircleCheck />
                    {payRunStatusLabel(run.status)}
                  </>
                ) : (
                  payRunStatusLabel(run.status)
                )}
              </Badge>
              {run.runKind !== "REGULAR" ? (
                <Badge variant="outline">
                  {run.runKind === "CORRECTION" ? "Correction" : "Off-cycle"}
                </Badge>
              ) : null}
            </div>
          }
          hint={
            run.sourceRunNumber
              ? `Sourced from ${run.sourceRunNumber}`
              : undefined
          }
        />
        <HubMetricTile
          label="Gross"
          value={run.totalGross}
          icon={Wallet}
          tone="info"
        />
        <HubMetricTile
          label="PAYE"
          value={run.totalPaye}
          icon={Receipt}
          tone="neutral"
        />
        <HubMetricTile
          label="NIS (EE)"
          value={run.totalNisEmployee}
          icon={ShieldCheck}
          tone="neutral"
        />
        <HubMetricTile
          label="Health"
          value={run.totalHealthSurcharge}
          icon={HeartPulse}
          tone="neutral"
        />
        <HubMetricTile
          label="Deductions"
          value={run.totalDeductions}
          icon={Minus}
          tone="warning"
        />
        <HubMetricTile
          label="Net"
          value={run.totalNet}
          icon={CircleDollarSign}
          tone="success"
        />
      </HubMetricGrid>

      {!isPosted ? (
        <HubAttentionStrip className="mt-4">
          {isApproved
            ? "Next: Post paysheet to freeze included payslips."
            : "Next: Calculate all if needed, then Approve paysheet before posting."}
        </HubAttentionStrip>
      ) : !paymentSummary?.prepared ? (
        <HubAttentionStrip className="mt-4">
          Next: Prepare payments, then download Excel/CSV or generate the FCB ACH
          salary file.{" "}
          <Link
            href={`/payroll/runs/${run.id}/payments`}
            className="font-medium underline underline-offset-2"
          >
            Open payments
          </Link>
        </HubAttentionStrip>
      ) : run.releaseSummary.pendingCount > 0 ||
        run.releaseSummary.unreleasedCount > 0 ? (
        <HubAttentionStrip className="mt-4">
          {run.releaseSummary.unreleasedCount > 0
            ? "Next: Release payslips from the Payslips tab, then process the email queue."
            : "Payslip emails are pending — process the queue under System Email."}{" "}
          <Link
            href={
              run.releaseSummary.unreleasedCount > 0
                ? `/payroll/runs/${run.id}/payslips`
                : "/administration/notifications/email"
            }
            className="font-medium underline underline-offset-2"
          >
            {run.releaseSummary.unreleasedCount > 0
              ? "Open payslips"
              : "System Email"}
          </Link>
        </HubAttentionStrip>
      ) : null}

      {isPosted ? (
        <HubPanel className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Payslip release</span>
              {run.releaseSummary.releasedCount > 0 ? (
                <>
                  <Badge variant="success">
                    {run.releaseSummary.releasedCount}/
                    {run.releaseSummary.postedCount} released
                  </Badge>
                  {run.releaseSummary.sentCount > 0 ? (
                    <Badge variant="outline">
                      {run.releaseSummary.sentCount} emailed
                    </Badge>
                  ) : null}
                  {run.releaseSummary.pendingCount > 0 ? (
                    <Badge variant="warning">
                      {run.releaseSummary.pendingCount} pending
                    </Badge>
                  ) : null}
                  {run.releaseSummary.failedCount > 0 ? (
                    <Badge variant="destructive">
                      {run.releaseSummary.failedCount} failed
                    </Badge>
                  ) : null}
                  {run.releaseSummary.skippedCount > 0 ? (
                    <Badge variant="outline">
                      {run.releaseSummary.skippedCount} skipped
                    </Badge>
                  ) : null}
                </>
              ) : (
                <Badge variant="warning">Not released</Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Payments</span>
              {paymentSummary?.prepared ? (
                <>
                  <Badge variant="success">
                    {paymentSummary.readyCount}/{paymentSummary.paymentCount}{" "}
                    ready
                  </Badge>
                  {paymentSummary.batchCount > 0 ? (
                    <Badge variant="outline">
                      {paymentSummary.batchCount} batch
                      {paymentSummary.batchCount === 1 ? "" : "es"}
                      {paymentSummary.latestBatchStatus
                        ? ` · ${paymentSummary.latestBatchStatus}`
                        : ""}
                    </Badge>
                  ) : (
                    <Badge variant="warning">No batch yet</Badge>
                  )}
                </>
              ) : (
                <Badge variant="warning">Not prepared</Badge>
              )}
              <Button
                nativeButton={false}
                size="sm"
                variant="outline"
                render={<Link href={`/payroll/runs/${run.id}/payslips`} />}
              >
                Payslips
              </Button>
              <Button
                nativeButton={false}
                size="sm"
                variant={paymentSummary?.prepared ? "outline" : "default"}
                render={<Link href={`/payroll/runs/${run.id}/payments`} />}
              >
                <Wallet />
                {paymentSummary?.prepared ? "Payments" : "Prepare"}
              </Button>
            </div>
          </div>
        </HubPanel>
      ) : null}

      <section className="mt-8">
        <HubMetricGrid columns={3}>
          <HubMetricTile
            label="Period"
            value={run.period.name}
            hint={`${run.period.periodStart} → ${run.period.periodEnd}`}
          />
          <HubMetricTile
            label="Created"
            value={formatDate(run.createdAt)}
            hint={run.createdByName ? `by ${run.createdByName}` : undefined}
          />
          <HubMetricTile
            label="Posted"
            value={formatDate(run.postedAt)}
            hint={run.postedByName ? `by ${run.postedByName}` : undefined}
          />
        </HubMetricGrid>
      </section>

      {run.lastRecalc || run.exports.length > 0 ? (
        <section className="mt-6 grid gap-4 text-sm md:grid-cols-3">
          {run.lastRecalc ? (
            <div>
              <p className="text-xs text-muted-foreground">Last recalculated</p>
              <p className="mt-1 font-medium">
                {formatDateTime(run.lastRecalc.at)}
              </p>
              {run.lastRecalc.byName ? (
                <p className="text-xs text-muted-foreground">
                  by {run.lastRecalc.byName}
                </p>
              ) : null}
            </div>
          ) : null}
          {run.exports.length > 0 ? (
            <div className="md:col-span-2">
              <p className="text-xs text-muted-foreground">Export history</p>
              <ul className="mt-1 space-y-0.5">
                {run.exports.map((entry, index) => (
                  <li
                    key={`${entry.kind}-${entry.at}-${index}`}
                    className="text-xs text-muted-foreground"
                  >
                    <span className="font-medium text-foreground">
                      {entry.label}
                    </span>{" "}
                    · {formatDateTime(entry.at)}
                    {entry.byName ? ` · ${entry.byName}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      {!isPosted ? (
        <p className="mt-6 text-sm text-muted-foreground">
          {isApproved ? (
            <>
              This paysheet is approved and locked. Figures and membership
              cannot change until you{" "}
              <span className="font-medium text-foreground">
                Unlock &amp; calculate all
              </span>
              , which returns the run to draft. Post freezes included payslips
              permanently.
            </>
          ) : isSupplemental ? (
            <>
              This {run.runKind === "CORRECTION" ? "correction" : "off-cycle"}{" "}
              draft creates its own payslips — the original posted payslip is
              not changed.
              {run.runKind === "CORRECTION" ? (
                <>
                  {" "}
                  Category deltas vs the source run are auto-suggested as{" "}
                  <span className="font-medium text-foreground">
                    CORRECTION
                  </span>{" "}
                  lines so this run pays the difference. Use{" "}
                  <span className="font-medium text-foreground">
                    Add adjustment
                  </span>{" "}
                  for extra manual amounts, then{" "}
                  <span className="font-medium text-foreground">
                    Calculate all
                  </span>{" "}
                  to refresh auto lines from current master data.
                </>
              ) : (
                <>
                  {" "}
                  Use{" "}
                  <span className="font-medium text-foreground">
                    Add adjustment
                  </span>{" "}
                  for one-off earning or deduction deltas, then{" "}
                  <span className="font-medium text-foreground">
                    Calculate all
                  </span>{" "}
                  if needed.
                </>
              )}{" "}
              When the sheet is complete,{" "}
              <span className="font-medium text-foreground">
                Approve paysheet
              </span>{" "}
              recalculates everyone, saves the draft, and locks it for posting.
            </>
          ) : (
            <>
              Draft amounts are snapshotted from the payslip calculation. Use{" "}
              <span className="font-medium text-foreground">Calculate all</span>{" "}
              to refresh included employees from current contracts and statutory
              configs. Excluded employees stay out of totals and are not posted.
              When the sheet is complete,{" "}
              <span className="font-medium text-foreground">
                Approve paysheet
              </span>{" "}
              recalculates everyone, saves the draft, and locks it for posting.
            </>
          )}
        </p>
      ) : (
        <p className="mt-6 text-sm text-muted-foreground">
          This run is posted. Included payslip amounts are frozen. Excluded
          employees were not posted and do not appear in official payslip
          history for this run.
        </p>
      )}

      <ExceptionsPanel flags={run.varianceFlags} currency={run.currency} />

      {isPosted ? (
        <details className="mt-10 rounded-lg border border-border/70 bg-muted/15 px-4 py-3 text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium text-foreground">
            GL export mapping
          </summary>
          <p className="mt-2">
            5000 Salary expense (debit gross), 5050 Employer NIS expense
            (debit employer NIS), 2100 Net payroll payable, 2110 PAYE payable,
            2120 NIS payable, 2130 Health surcharge payable. This is a default
            chart-of-accounts stub for review before import.
          </p>
        </details>
      ) : null}
    </>
  );
}
