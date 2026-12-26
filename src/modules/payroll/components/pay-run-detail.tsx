"use client";

import { AddExpensesToPayRunButton } from "@/src/modules/expenses/components/add-expenses-to-pay-run";
import { formatMoney, humanizeEnum } from "@/src/lib/format";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import Link from "@/src/components/app/link";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import {
  Archive,
  ChevronRight,
  CircleCheck,
  Download,
  FileText,
  Lock,
  Pencil,
  Plus,
  Printer,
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
import { Input } from "@/components/ui/input";
import { FieldLabel } from "@/src/components/ui/field";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { HubPanel } from "@/src/components/layout/hub-ui";
import { payRunStatusBadgeVariant } from "@/src/config/ui-colors";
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
  updatePayrollLineItem,
  type PayRunFormState,
} from "@/src/modules/payroll/actions/manage-pay-run";
import { PayRunDraftAdjustments } from "@/src/modules/payroll/components/pay-run-draft-adjustments";
import type {
  PayRunDetail,
  PayRunPayslipRow,
} from "@/src/modules/payroll/data/get-pay-runs";
import { LEFT_OUT_GRATUITY, LEFT_OUT_GRATUITY_POSTED } from "@/src/modules/payroll/lib/gratuity-on-run";
import { approverNames, BUSY_RECALCULATING_REASON, preparedItText, type PayRunApproval, type PayRunMoves } from "@/src/modules/payroll/lib/pay-run-moves";
import { OUT_OF_DATE_REASON } from "@/src/modules/payroll/lib/pay-engine-job-status";
import {
  isPayRunPosted,
  payRunStatusLabel,
} from "@/src/modules/payroll/lib/pay-run-lifecycle";
import {
  PAYSLIP_PDF_DOWNLOAD_LABEL,
  PAYSLIP_PRINT_ACTION_LABEL,
} from "@/src/modules/payroll/lib/payslip-print";
import {
  fixableTaxProfileYear,
  taxProfileHref,
} from "@/src/modules/payroll/lib/tax-profile-year";
import {
  canRetryPayslipEmailDelivery,
  payslipEmailDeliveryStatusLabel,
} from "@/src/modules/payroll/lib/payslip-release";
import { RetryPayslipEmailButton } from "@/src/modules/payroll/components/payslip-delivery-ops";
import {
  correctionCodeForKind,
  defaultAdjustmentLabel,
  isCorrectionAdjustmentCode,
  isSupplementalPayRunKind,
  salaryAdjustmentDefaults,
  type PayrollAdjustmentKind,
  type SalaryAdjustmentKind,
} from "@/src/modules/payroll/lib/payroll-adjustment-line";
import { MoneyAmount } from "@/src/components/money-amount";
import { PageAlert } from "@/src/components/ui/page-alert";
import { LeftOutNotice } from "@/src/modules/payroll/components/left-out-notice";
import { PayRunClosingListCard } from "@/src/modules/payroll/components/pay-run-closing-list";
import type { PayRunPayFacts } from "@/src/modules/payroll/lib/pay-run-pay-facts";
import { remittanceKitHref } from "@/src/modules/payroll/lib/statutory-remittance-kit";
import { UNCERTAIN_EXPORT_LABEL, UNCERTAIN_EXPORT_NOTE } from "@/src/lib/uncertain-export";
import { PayRunNextStepCard } from "@/src/modules/payroll/components/pay-run-next-step-card";
import type { PayProblemGroup } from "@/src/modules/payroll/lib/pay-problem-groups";
import { payRunNextStep } from "@/src/modules/payroll/lib/pay-run-next-step";
import type { LeftOutPerson } from "@/src/modules/payroll/lib/left-out";
import { isEndedContractReason } from "@/src/modules/payroll/lib/ended-contract-exclusion";
import {
  formatDisplayDateTime,
} from "@/src/lib/format";
import { PayRunWorkspaceHeaderActions } from "@/src/modules/payroll/components/pay-run-workspace-shell";
import {
  evaluatePayRunCloseGates,
  type PayRunCloseGate,
} from "@/src/modules/payroll/lib/pay-run-close-policy";
import { afterChecks, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: PayRunFormState = {
  status: "idle",
  message: "",
};

function formatDateTime(iso: string | null) {
  return formatDisplayDateTime(iso, { fallback: "—" });
}

function RecalculatePayRunButton({
  payRunId,
  isApproved,
  approval,
  hideTrigger = false,
  formRef,
}: {
  payRunId: string;
  isApproved: boolean;
  approval: PayRunApproval | null;
  hideTrigger?: boolean;
  formRef?: RefObject<HTMLFormElement | null>;
}) {
  const [state, formAction, pending] = useActionState(
    recalculateDraftPayRun,
    initialState,
  );
  // Ask first when it costs something: an approved run goes back to draft, and
  // whoever calculates a run can't approve it (two-person rule).
  const others = approverNames(approval?.names ?? []);
  const givesUp = approval?.calculatingGivesItUp
    ? `Whoever calculates a run can't approve it, so you will no longer be able to. ${others ? `${others} still can.` : "Nobody else is set up to approve it."}`
    : null;
  const confirmSubmit = useConfirmSubmit();
  const confirmUnlock = confirmSubmit.handler(() =>
    isApproved
      ? {
          title: "Unlock this approved pay run?",
          description:
            `Calculating again clears the approval. The run goes back to draft and must be approved again before it can be posted.${givesUp ? ` ${givesUp}` : ""}`,
          confirmLabel: "Unlock and calculate",
          tone: "destructive",
        }
      : givesUp
        ? { title: "Calculate it yourself?", description: givesUp, confirmLabel: "Calculate all" }
        : null,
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
    <form
      ref={formRef}
      action={formAction}
      onSubmit={confirmUnlock}
      className={hideTrigger ? "hidden" : undefined}
    >
      {confirmSubmit.dialog}
      <input type="hidden" name="payRunId" value={payRunId} />
      {hideTrigger ? null : (
        <Button type="submit" variant="outline" disabled={pending}>
          <RefreshCw />
          {pending
            ? "Calculating…"
            : isApproved
              ? "Unlock & calculate all"
              : "Calculate all"}
        </Button>
      )}
    </form>
  );
}

function ApprovePayRunButton({
  payRunId,
  varianceFlagCount,
  quiet = false,
}: {
  payRunId: string;
  varianceFlagCount: number;
  /** Problems are still listed, so looking at them is the main button. */
  quiet?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useKeepValuesFormAction(
    approveDraftPayRun,
    initialState, { resetOnSuccess: true },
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
        variant={quiet ? "outline" : "success"}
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
                {varianceFlagCount} net pay change
                {varianceFlagCount === 1 ? "" : "s"} to explain (listed under Who
                changed). Add a note before approving. A different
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
          onSubmit={formAction}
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
  open: openProp,
  onOpenChange,
  hideTrigger = false,
}: {
  payRunId: string;
  runNumber: string;
  periodName: string;
  status: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = openProp ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  const [typed, setTyped] = useState("");
  const [state, formAction, pending] = useKeepValuesFormAction(
    deleteDraftPayRun,
    initialState, { resetOnSuccess: true },
  );
  const statusLabel = payRunStatusLabel(status);
  const isFrozen = isPayRunPosted(status);

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
      setOpen(false);
    }
  }, [state, setOpen]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {hideTrigger ? null : (
        <Button
          type="button"
          variant="destructive"
          onClick={() => setOpen(true)}
        >
          <Trash2 />
          Delete{isFrozen ? "" : status === "DRAFT" ? " draft" : ""}
        </Button>
      )}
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
              ? ", and the payments made from it"
              : " (excluded employees included)"}
            . The period will be freed when no other runs remain so you can
            create a new run for the same month.
            {isFrozen ? (
              <>
                {" "}
                What posting changed is put back: loan balances, leave paid
                out, expense claims and gratuity. If the bank was already told
                to pay, that money has still gone out, and paying the month
                again would pay people twice. Its number won&apos;t be used
                again. This can&apos;t be undone.
              </>
            ) : (
              " If this is the newest pay run, the next one takes its number."
            )}
          </DialogDescription>
        </DialogHeader>
        {isFrozen ? (
          <div>
            <FieldLabel htmlFor={`delete-run-${payRunId}`}>
              Type <span className="font-mono font-semibold">{runNumber}</span> to confirm
            </FieldLabel>
            <Input
              id={`delete-run-${payRunId}`}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              className="mt-2"
            />
          </div>
        ) : null}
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
          <form onSubmit={formAction}>
            <input type="hidden" name="payRunId" value={payRunId} />
            <input type="hidden" name="confirmRunNumber" value={typed.trim()} />
            <Button type="submit" variant="destructive" disabled={pending || (isFrozen && typed.trim() !== runNumber)}>
              <Trash2 />
              {pending ? "Deleting…" : "Delete pay run"}
            </Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReconcilePayRunButton({
  payRunId,
  hideTrigger = false,
  formRef,
}: {
  payRunId: string;
  hideTrigger?: boolean;
  formRef?: RefObject<HTMLFormElement | null>;
}) {
  const [state, formAction, pending] = useActionState(
    reconcilePayRun,
    initialState,
  );
  const confirmSubmit = useConfirmSubmit();
  const confirmReconcile = confirmSubmit.handler({
    title: "Mark this pay run reconciled?",
    description:
      "Do this once the bank statement shows every payment from this run. The run is then treated as settled.",
    confirmLabel: "Mark reconciled",
  });

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    }
  }, [state]);

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={confirmReconcile}
      className={hideTrigger ? "hidden" : undefined}
    >
      {confirmSubmit.dialog}
      <input type="hidden" name="payRunId" value={payRunId} />
      {hideTrigger ? null : (
        <Button type="submit" variant="success" disabled={pending}>
          <ShieldCheck />
          {pending ? "Reconciling…" : "Mark reconciled"}
        </Button>
      )}
    </form>
  );
}

function ClosePayRunButton({
  payRunId,
  gates,
  open: openProp,
  onOpenChange,
  hideTrigger = false,
}: {
  payRunId: string;
  gates: PayRunCloseGate[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = openProp ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;
  const [state, formAction, pending] = useKeepValuesFormAction(
    closePayRun,
    initialState, { resetOnSuccess: true },
  );
  const blocking = gates.filter((gate) => !gate.satisfied);
  const waiveRequired = blocking.length > 0;

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success") {
      toast.success(state.message);
      setOpen(false);
    }
  }, [state, setOpen]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {hideTrigger ? null : (
        <Button type="button" variant="warning" onClick={() => setOpen(true)}>
          <Archive />
          Close run
        </Button>
      )}
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>Close this pay run?</DialogTitle>
          <DialogDescription>
            A closed run can&apos;t be opened again. A later payment needs a
            correction or off-cycle run. Tax, NIS and Health Surcharge payments
            are followed separately.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={formAction} className="flex flex-col gap-3">
          <input type="hidden" name="payRunId" value={payRunId} />
          <ul className="space-y-1.5 rounded-md border border-border/70 bg-muted/15 px-3 py-2.5 text-sm">
            {gates.map((gate) => (
              <li
                key={gate.id}
                className="flex items-start justify-between gap-3"
              >
                <span className="min-w-0">
                  <span className="font-medium">{gate.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {gate.hint}
                  </span>
                </span>
                <Badge variant={gate.satisfied ? "success" : "warning"}>
                  {gate.satisfied ? "Done" : "Not done"}
                </Badge>
              </li>
            ))}
          </ul>
          {waiveRequired ? (
            <label className="grid gap-1.5 text-xs" htmlFor="closeWaiveReason">
              <span className="text-muted-foreground">
                Why close it now? (needed, and kept on the record)
              </span>
              <Textarea
                id="closeWaiveReason"
                name="closeWaiveReason"
                rows={3}
                required
                minLength={8}
                placeholder="For example: the bank confirmed by phone, and the file will be marked later."
              />
              {state.fieldErrors?.closeWaiveReason ? (
                <span className="text-destructive">
                  {state.fieldErrors.closeWaiveReason}
                </span>
              ) : null}
            </label>
          ) : null}
          {state.status === "error" ? (
            <p className="text-xs text-destructive">{state.message}</p>
          ) : null}
          <DialogFooter>
            <DialogClose
              render={
                <Button type="button" variant="outline" disabled={pending} />
              }
            >
              Cancel
            </DialogClose>
            <Button type="submit" variant="warning" disabled={pending}>
              <Archive />
              {pending
                ? "Closing…"
                : waiveRequired
                  ? "Close anyway"
                  : "Close run"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** People left out because their contract ended before this period. */
function EndedContractNotice({
  runId,
  payslips,
}: {
  runId: string;
  payslips: PayRunPayslipRow[];
}) {
  const leftOut = payslips.filter(
    (slip) => slip.isExcluded && isEndedContractReason(slip.exclusionReason),
  );
  if (leftOut.length === 0) {
    return null;
  }
  return (
    <PageAlert
      severity="warning"
      title={`${leftOut.length} ${leftOut.length === 1 ? "person" : "people"} left out: contract ended`}
      data-testid="pay-run-ended-contracts"
    >
      <ul className="space-y-1">
        {leftOut.map((slip) => (
          <li key={slip.id}>
            <span className="font-medium text-foreground">
              {slip.employeeName} ({slip.employeeNumber})
            </span>{" "}
            · {slip.exclusionReason}
          </li>
        ))}
      </ul>
      <p className="mt-2">
        If they are still working, renew their contract, re-include them under{" "}
        <Link
          href={`/payroll/runs/${runId}/payslips`}
          className="font-medium text-foreground underline underline-offset-4"
        >
          Payslips
        </Link>
        , then use Calculate all. If they have left, finish their exit.
      </p>
    </PageAlert>
  );
}

const hasGratuityLine = (slip: PayRunPayslipRow) =>
  slip.lineItems.some((line) => line.code === "GRATUITY");

function ExcludePayslipControls({
  runId,
  slip,
}: {
  runId: string;
  slip: PayRunPayslipRow;
}) {
  const [open, setOpen] = useState(false);
  // This row goes when it works, so the message comes from the result.
  const [state, formAction, pending] = useKeepValuesFormAction(
    async (previous: PayRunFormState, formData: FormData) => {
      const result = await excludePayslipFromPayRun(previous, formData);
      if (result.status === "error") toast.error(result.message);
      if (result.status === "success") {
        toast.success(result.message);
        setOpen(false);
      }
      return result;
    },
    initialState, { resetOnSuccess: true },
  );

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
      onSubmit={formAction}
      className="flex w-full min-w-0 flex-col gap-2 lg:col-span-full"
    >
      <input type="hidden" name="payRunId" value={runId} />
      <input type="hidden" name="payslipId" value={slip.id} />
      <label
        className="text-xs text-muted-foreground"
        htmlFor={`reason-${slip.id}`}
      >
        Exclusion reason (required)
      </label>
      {hasGratuityLine(slip) ? (
        <p className="text-xs text-muted-foreground">{LEFT_OUT_GRATUITY}</p>
      ) : null}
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
  const [state, formAction, pending] = useKeepValuesFormAction(
    reincludePayslipInPayRun,
    initialState, { resetOnSuccess: true },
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
    <form onSubmit={formAction}>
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
  label,
  isGratuity = false,
}: {
  payRunId: string;
  lineItemId: string;
  label?: string;
  isGratuity?: boolean;
}) {
  // This row goes when it works, so the message comes from the result.
  const [, formAction, pending] = useKeepValuesFormAction(
    async (previous: PayRunFormState, formData: FormData) => {
      const result = await deletePayrollLineItem(previous, formData);
      if (result.status === "error") toast.error(result.message);
      if (result.status === "success") {
        toast.success(result.message);
      }
      return result;
    },
    initialState, { resetOnSuccess: true },
  );

  const confirmRemove = useConfirmSubmit();

  return (
    <form
      
      onSubmit={afterChecks(confirmRemove.handler({
        title: label ? `Remove “${label}”?` : "Remove this line?",
        description: isGratuity
          ? "The gratuity and its tax come off this draft payslip, and the payslip is worked out again. The gratuity stays approved, so you can add it to a pay run again from the Gratuity page."
          : "It comes off this draft payslip and the payslip is worked out again. You can add it back if needed.",
        confirmLabel: "Remove",
        tone: "destructive",
      }), formAction)}
    >
      <input type="hidden" name="payRunId" value={payRunId} />
      <input type="hidden" name="lineItemId" value={lineItemId} />
      <Button type="submit" size="sm" variant="ghost" disabled={pending}>
        <Trash2 />
        Remove
      </Button>
      {confirmRemove.dialog}
    </form>
  );
}

/** Edit a line on a draft payslip in place (same checks as adding one). */
function EditLineItemForm({
  payRunId,
  line,
  onDone,
}: {
  payRunId: string;
  line: PayRunPayslipRow["lineItems"][number];
  onDone: () => void;
}) {
  // The form closes on success, so toast from the result.
  const [state, formAction, pending] = useKeepValuesFormAction(
    async (previous: PayRunFormState, formData: FormData) => {
      const result = await updatePayrollLineItem(previous, formData);
      if (result.status === "success") {
        toast.success(result.message);
        onDone();
      } else if (result.status === "error") {
        toast.error(
          result.fieldErrors?.notes ||
            result.fieldErrors?.amount ||
            result.fieldErrors?.label ||
            result.message,
        );
      }
      return result;
    },
    initialState, { resetOnSuccess: true },
  );
  // Keep the stored sign: a period salary change can be a negative amount.
  const amountDefault = line.amountValue
    ? Number(line.amountValue).toFixed(2)
    : "";

  return (
    <form
      onSubmit={formAction}
      className="mt-2 grid w-full gap-2 rounded-md border border-border/70 bg-muted/30 p-2 sm:grid-cols-[1fr_8rem_1fr]"
    >
      <input type="hidden" name="payRunId" value={payRunId} />
      <input type="hidden" name="lineItemId" value={line.id} />
      <label className="grid gap-1">
        <span className="text-muted-foreground">Label</span>
        <input
          name="label"
          required
          defaultValue={line.label}
          className="h-8 rounded-md border border-input bg-background px-2"
          aria-invalid={Boolean(state.fieldErrors?.label)}
        />
      </label>
      <label className="grid gap-1">
        <span className="text-muted-foreground">Amount</span>
        <input
          name="amount"
          type="number"
          step="0.01"
          required
          defaultValue={amountDefault}
          className="h-8 rounded-md border border-input bg-background px-2"
          aria-invalid={Boolean(state.fieldErrors?.amount)}
        />
      </label>
      <label className="grid gap-1">
        <span className="text-muted-foreground">Reason</span>
        <input
          name="notes"
          defaultValue={line.notes ?? ""}
          placeholder="Why is this amount needed?"
          className="h-8 rounded-md border border-input bg-background px-2"
          aria-invalid={Boolean(state.fieldErrors?.notes)}
        />
      </label>
      {line.lineType === "EARNING" ? (
        <label className="flex items-center gap-2 text-muted-foreground sm:col-span-3">
          <input name="isTaxable" type="checkbox" defaultChecked={line.isTaxable} />
          Taxable earning
        </label>
      ) : null}
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function LineItemRow({
  runId,
  line,
  canEdit,
  withGratuity = false,
}: {
  runId: string;
  line: PayRunPayslipRow["lineItems"][number];
  canEdit: boolean;
  /** The payslip has a gratuity, which its tax line follows. */
  withGratuity?: boolean;
}) {
  const isAdjustment = isCorrectionAdjustmentCode(line.code);
  const [editing, setEditing] = useState(false);
  // Stored, hand-made lines only: not auto deltas, snapshot rows or gratuity.
  const canEditLine =
    canEdit &&
    !line.isAutoDelta &&
    line.amountValue != null &&
    line.code !== "SNAPSHOT" &&
    line.code !== "GRATUITY" &&
    line.code !== "GRATUITY_TAX";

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
        <div className="flex items-center gap-1">
          {canEditLine && !editing ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setEditing(true)}
            >
              <Pencil />
              Edit
            </Button>
          ) : null}
          {line.code === "GRATUITY_TAX" && withGratuity ? (
            <span className="text-muted-foreground">
              Comes off with the gratuity
            </span>
          ) : (
            <RemoveLineItemButton
              payRunId={runId}
              lineItemId={line.id}
              label={line.label}
              isGratuity={line.code === "GRATUITY"}
            />
          )}
        </div>
      ) : null}
      {editing && canEditLine ? (
        <EditLineItemForm
          payRunId={runId}
          line={line}
          onDone={() => setEditing(false)}
        />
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
  const [state, formAction, pending] = useKeepValuesFormAction(
    addPayrollLineItem,
    initialState, { resetOnSuccess: true },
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
    <div className="space-y-3 rounded-lg border border-info/40 bg-info/10 p-3">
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
        onSubmit={formAction}
        className="grid gap-2 lg:grid-cols-6"
      >
        <input type="hidden" name="payRunId" value={runId} />
        <input type="hidden" name="payslipId" value={slip.id} />
        <input type="hidden" name="lineType" value={kind} />
        <input type="hidden" name="code" value={correctionCodeForKind(kind)} />
        <input type="hidden" name="label" value={defaultAdjustmentLabel(kind)} />

        <fieldset className="grid gap-1 text-xs lg:col-span-2">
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
            placeholder="e.g. 0.00"
            required
            aria-invalid={Boolean(state.fieldErrors?.amount)}
          />
          {state.fieldErrors?.amount ? (
            <p className="text-destructive">{state.fieldErrors.amount}</p>
          ) : null}
        </label>

        <label className="grid gap-1 text-xs lg:col-span-2">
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
          <div className="hidden lg:block" aria-hidden />
        )}

        <div className="flex items-end lg:col-span-6">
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
  const [state, formAction, pending] = useKeepValuesFormAction(
    addPayrollLineItem,
    initialState, { resetOnSuccess: true },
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
    <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-3">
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
        onSubmit={formAction}
        className="grid gap-2 lg:grid-cols-6"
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

        <fieldset className="grid gap-2 text-xs lg:col-span-3">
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
            placeholder="e.g. 0.00"
            required
            aria-invalid={Boolean(state.fieldErrors?.amount)}
          />
          {state.fieldErrors?.amount ? (
            <p className="text-destructive">{state.fieldErrors.amount}</p>
          ) : null}
        </label>

        <label className="grid gap-1 text-xs lg:col-span-2">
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

        <div className="flex items-end lg:col-span-6">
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
  const [state, formAction, pending] = useKeepValuesFormAction(
    addPayrollLineItem,
    initialState, { resetOnSuccess: true },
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
      onSubmit={formAction}
      className="grid gap-2 lg:grid-cols-6"
    >
      <input type="hidden" name="payRunId" value={runId} />
      <input type="hidden" name="payslipId" value={slip.id} />
      <div className="lg:col-span-6 flex flex-wrap items-center gap-2">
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
      <label className="grid gap-1 text-xs lg:col-span-2">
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
          placeholder="e.g. 0.00"
          required
        />
      </label>
      <label className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
        <input name="isTaxable" type="checkbox" defaultChecked />
        Taxable earning
      </label>
      <label className="grid gap-1 text-xs lg:col-span-5">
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
    <div className="mt-3 space-y-3 rounded-lg border border-border/70 bg-muted/15 p-3 lg:col-span-full">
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
              withGratuity={hasGratuityLine(slip)}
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
      ? "text-success"
      : comparison.netDirection === "decrease"
        ? "text-destructive"
        : "text-muted-foreground";

  const correctedLabel =
    runKind === "CORRECTION" ? "Corrected (implied)" : "This run";
  const deltaLabel =
    runKind === "CORRECTION" ? "Delta payment" : "Difference";

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-3 lg:col-span-full">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Correction delta vs {comparison.sourceLabel}
      </p>
      <div className="min-w-0 overflow-x-auto">
      <div className="grid min-w-[20rem] grid-cols-[7.5rem_1fr_1fr_1fr] gap-x-3 gap-y-1 text-xs">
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
      </div>

      {comparison.lineDeltas.length > 0 ? (
        <div className="space-y-1 border-t border-warning/40 pt-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            What changed, line by line
          </p>
          <ul className="space-y-1 text-xs">
            {comparison.lineDeltas.map((line) => {
              const tone =
                line.direction === "increase"
                  ? "text-success"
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
        <p className="border-t border-warning/40 pt-2 text-xs text-muted-foreground">
          No category differences vs the source run — nothing auto-suggested.
        </p>
      ) : null}
    </div>
  );
}

function payslipRowStatusLabel(slip: PayRunPayslipRow): string {
  if (slip.isExcluded) return "Excluded";
  if (slip.releasedAt) {
    const delivery = payslipEmailDeliveryStatusLabel(slip.emailDeliveryStatus);
    return delivery ? `Released · ${delivery}` : "Released";
  }
  if (slip.status === "POSTED") return "Posted";
  return "Draft";
}

function payslipRowStatusClass(slip: PayRunPayslipRow): string {
  if (slip.isExcluded) return "text-muted-foreground/80";
  if (slip.emailDeliveryStatus === "FAILED") return "text-destructive";
  if (slip.emailDeliveryStatus === "PENDING") return "text-warning-ink";
  if (slip.releasedAt) return "text-foreground";
  if (slip.status === "POSTED") return "text-foreground/80";
  return "text-muted-foreground";
}

export function PayRunPayslipRow({
  runId,
  slip,
  canEdit,
  isPosted,
  runKind,
  currency,
  expanded = false,
  onToggle,
}: {
  runId: string;
  slip: PayRunPayslipRow;
  canEdit: boolean;
  isPosted: boolean;
  runKind: PayRunDetail["runKind"];
  currency: string;
  expanded?: boolean;
  onToggle?: () => void;
}) {
  const statusLabel = payslipRowStatusLabel(slip);
  const metaLine =
    [slip.jobTitle, slip.departmentName].filter(Boolean).join(" · ") || "—";
  const panelId = `payslip-row-${slip.id}`;
  const canRetryEmail =
    canEdit &&
    canRetryPayslipEmailDelivery({
      status: slip.status,
      releasedAt: slip.releasedAt,
      emailDeliveryStatus: slip.emailDeliveryStatus,
    });

  const taxProfileYear =
    canEdit && !slip.isExcluded
      ? (slip.payrollWarnings
          .map((warning) => fixableTaxProfileYear(warning))
          .find((year) => year != null) ?? null)
      : null;

  const overflowItems: OverflowMenuItem[] = [
    { key: "view", label: "View payslip", href: slip.viewHref },
    {
      key: "pdf",
      label: PAYSLIP_PDF_DOWNLOAD_LABEL,
      href: slip.pdfHref,
    },
    {
      key: "print",
      label: PAYSLIP_PRINT_ACTION_LABEL,
      href: slip.printHref,
    },
    ...(taxProfileYear != null
      ? [
          {
            key: "tax-profile",
            label: `Record ${taxProfileYear} TD1`,
            href: taxProfileHref(slip.employeeId, taxProfileYear),
          },
        ]
      : []),
  ];

  return (
    <div className="py-3">
      <div className="grid gap-3 lg:grid-cols-[1fr_8rem_auto] lg:items-center">
        <button
          type="button"
          className="flex min-w-0 items-start gap-2 rounded-sm text-left outline-none transition-colors hover:bg-muted/25 focus-visible:ring-2 focus-visible:ring-ring/40"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => onToggle?.()}
        >
          <ChevronRight
            className={cn(
              "mt-1 size-4 shrink-0 text-muted-foreground transition-transform",
              expanded && "rotate-90",
            )}
            aria-hidden
          />
          <span className="min-w-0">
            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium text-foreground">
                {slip.employeeName}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {slip.employeeNumber}
              </span>
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {metaLine}
              <span aria-hidden="true"> · </span>
              <span className={payslipRowStatusClass(slip)}>{statusLabel}</span>
              {!slip.isExcluded && slip.payrollWarnings.length > 0 ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-warning-ink">
                    {slip.payrollWarnings.length === 1
                      ? slip.payrollWarnings[0]
                      : `${slip.payrollWarnings.length} warnings`}
                  </span>
                </>
              ) : null}
            </span>
          </span>
        </button>

        <div className="pl-6 lg:pl-0">
          {!slip.isExcluded ? (
            <>
              <p className="text-xs text-muted-foreground">Net</p>
              <p className="text-sm font-medium tabular-nums">{slip.netPay}</p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Not in run totals</p>
          )}
        </div>

        <div
          className="flex justify-end pl-6 lg:pl-0"
          data-row-action
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <OverflowMenu
            label={`Actions for ${slip.employeeName}`}
            items={overflowItems}
          />
        </div>
      </div>

      {expanded ? (
        <div id={panelId} className="mt-3 space-y-3 pl-6 md:pl-6">
          {!slip.isExcluded ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Gross</p>
                <p className="text-sm font-medium tabular-nums">
                  {slip.grossPay}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Deductions</p>
                <p className="text-sm font-medium tabular-nums">
                  {slip.totalDeductions}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Net</p>
                <p className="text-sm font-medium tabular-nums">{slip.netPay}</p>
              </div>
            </div>
          ) : (
            <div className="space-y-1 text-xs text-muted-foreground">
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
              <p>Not included in run totals or posted payslips.</p>
              {hasGratuityLine(slip) ? (
                <p className="text-foreground">
                  {isPosted ? LEFT_OUT_GRATUITY_POSTED : LEFT_OUT_GRATUITY}
                </p>
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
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
                  render={<Link href={slip.pdfHref} />}
                >
                  <Download />
                  {PAYSLIP_PDF_DOWNLOAD_LABEL}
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
                {canRetryEmail ? (
                  <RetryPayslipEmailButton
                    payRunId={runId}
                    payslipId={slip.id}
                  />
                ) : null}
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
      ) : null}
    </div>
  );
}

/** Header payments link: complete is green, partial is amber, none ready is red. */
function paymentProgressClass(
  summary: {
    prepared: boolean;
    readyCount: number;
    paymentCount: number;
  } | null,
): string {
  if (!summary?.prepared) return "text-warning-ink";
  if (
    summary.paymentCount > 0 &&
    summary.readyCount >= summary.paymentCount
  ) {
    return "text-success";
  }
  if (summary.readyCount === 0) return "text-destructive";
  return "text-warning-ink";
}

export function PayRunDetailView({
  run,
  canManage,
  moves,
  approval = null,
  paymentSummary = null,
  remittanceComplete = false,
  pendingExpenseCount = 0,
  references = null,
  leftOut = [],
  dutyNotice = null,
  jobNotice = null,
  problems = null,
  problemGroups,
  progress,
  pay = null,
  totals = null,
  changes = null,
}: {
  /** The run's problems by kind: they decide the next step. */
  problemGroups: PayProblemGroup[];
  /** The seven steps (server-rendered). */
  progress: React.ReactNode;
  /** The bank and the payslips, once posted. */
  pay?: PayRunPayFacts | null;
  /** Totals, with what moved since last time (server-rendered). */
  totals?: React.ReactNode;
  /** Whose pay changed, and why (server-rendered). */
  changes?: React.ReactNode;
  /** The run's problem list (server-rendered, Pay engine step 4). */
  problems?: React.ReactNode;
  /** Background work on the run, with progress (server-rendered). */
  jobNotice?: React.ReactNode;
  run: PayRunDetail;
  /** People in the group who work here and are not on the run. */
  leftOut?: LeftOutPerson[];
  /** People whose assumption of duty is still open (server-rendered). */
  dutyNotice?: React.ReactNode;
  /** Registry references card (server-rendered). */
  references?: React.ReactNode;
  /** Approved expense claims for people on this draft run. */
  pendingExpenseCount?: number;
  canManage: boolean;
  /** Pay engine: what this viewer can do to the run next, and why not. */
  moves: PayRunMoves;
  /** While the run is open: who can approve it. */
  approval?: PayRunApproval | null;
  paymentSummary?: {
    prepared: boolean;
    paymentCount: number;
    readyCount: number;
    batchCount: number;
    latestBatchStatus: string | null;
    hasMarkedSent?: boolean;
  } | null;
  remittanceComplete?: boolean;
}) {
  const [postState, postAction, postPending] = useKeepValuesFormAction(
    postPayRun,
    initialState, { resetOnSuccess: true },
  );
  const postConfirm = useConfirmSubmit();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const recalculateFormRef = useRef<HTMLFormElement>(null);
  const reconcileFormRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (postState.status === "error") {
      toast.error(postState.message);
    }
  }, [postState]);

  const isPosted = isPayRunPosted(run.status);
  const isApproved = run.status === "APPROVED";
  const isSupplemental = isSupplementalPayRunKind(run.runKind);
  const unexplainedVarianceCount = run.varianceFlags.length;
  const canDelete = moves.delete.allowed;
  const canClose = moves.close.allowed;
  const canRecalculate = moves.recalculate.allowed;
  const canApprove = moves.approve.allowed;
  const approveBlockedReason = moves.approve.reason;
  const canPost = moves.post.allowed;
  const postBlockedReason = moves.post.reason;
  const canReconcile = moves.reconcile.allowed;
  const recalculateIsPrimary = canRecalculate && !canApprove && !canPost;

  const closeGates = evaluatePayRunCloseGates({
    status: run.status,
    paymentPrepared: Boolean(paymentSummary?.prepared),
    disburseSentOrReconciled: Boolean(
      paymentSummary?.hasMarkedSent || run.status === "RECONCILED",
    ),
    postedPayslipCount: run.releaseSummary.postedCount,
    unreleasedCount: run.releaseSummary.unreleasedCount,
    releasePendingCount: run.releaseSummary.pendingCount,
  });

  const next = payRunNextStep({
    status: run.status,
    groups: problemGroups,
    approvers: approval?.names,
    pay,
    remitNext: remittanceComplete ? null : "pay and file PAYE, NIS and Health Surcharge for this month",
  });

  const postedOverflowItems: OverflowMenuItem[] = [
    ...(canReconcile
      ? [
          {
            key: "reconcile",
            label: "Mark reconciled",
            onSelect: () => reconcileFormRef.current?.requestSubmit(),
          },
        ]
      : []),
    ...(paymentSummary?.prepared
      ? [
          {
            key: "disburse",
            label: "Payments",
            href: `/payroll/runs/${run.id}/payments`,
          },
          {
            key: "ach",
            label: "First Citizens file (optional)",
            href: `/payroll/runs/${run.id}/ach`,
          },
        ]
      : []),
    ...(canManage
      ? [
          {
            key: "gl-export",
            label: "Accounting journal",
            href: `/reports/payroll/journal?run=${run.id}`,
          },
          {
            key: "supplemental",
            label: "Correction / off-cycle",
            href: `/payroll/runs/${run.id}/supplemental`,
          },
        ]
      : []),
    ...(canClose
      ? [
          {
            key: "close",
            label: "Close run",
            onSelect: () => setCloseOpen(true),
            separatorBefore: true,
          },
        ]
      : []),
    ...(canDelete
      ? [
          {
            key: "delete",
            label: "Delete pay run",
            onSelect: () => setDeleteOpen(true),
            destructive: true,
            separatorBefore: !canClose,
          },
        ]
      : []),
  ];

  // Derived from plain flags (not the items array, whose handlers close over
  // a ref) so render never depends on ref-carrying values.
  const showDraftOverflow =
    (canRecalculate && !recalculateIsPrimary) || canDelete;

  const draftOverflowItems: OverflowMenuItem[] = [
    ...(canRecalculate && !recalculateIsPrimary
      ? [
          {
            key: "recalculate",
            label: isApproved ? "Unlock & calculate all" : "Calculate all",
            onSelect: () => recalculateFormRef.current?.requestSubmit(),
          },
        ]
      : []),
    ...(canDelete
      ? [
          {
            key: "delete",
            label: run.status === "DRAFT" ? "Delete draft" : "Delete pay run",
            onSelect: () => setDeleteOpen(true),
            destructive: true,
            separatorBefore: canRecalculate && !recalculateIsPrimary,
          },
        ]
      : []),
  ];

  const waitingClass = "inline-flex min-h-10 items-center gap-1.5 text-sm text-muted-foreground";
  const nextActions = (
    <>
      {next.kind === "problems" ? (
        <Button nativeButton={false} render={<a href="#problems" />}>Look at them</Button>
      ) : null}
      {canApprove ? (
        <ApprovePayRunButton payRunId={run.id} varianceFlagCount={unexplainedVarianceCount} quiet={next.kind === "problems"} />
      ) : approveBlockedReason ? (
        <span className={cn(waitingClass, "max-w-sm")} title={approveBlockedReason}>
          <Lock className="size-3.5 shrink-0" aria-hidden />
          {approveBlockedReason === BUSY_RECALCULATING_REASON ? "Waiting for the recalculation" : preparedItText(approval?.names ?? [])}
        </span>
      ) : null}
      {postBlockedReason ? (
        <span className={waitingClass} title={postBlockedReason}>
          <Lock className="size-3.5" aria-hidden />
          {postBlockedReason === BUSY_RECALCULATING_REASON
            ? "Waiting for the recalculation"
            : postBlockedReason === OUT_OF_DATE_REASON
              ? "Out of date: press Calculate all"
              : "Waiting for a second officer to post"}
        </span>
      ) : canPost ? (
        <form
          
          onSubmit={afterChecks(postConfirm.handler({
            title: `Post the ${run.period.name} paysheet?`,
            description: (
              <span className="grid gap-1">
                <span>
                  {run.employeeCount} {run.employeeCount === 1 ? "person" : "people"} ·
                  gross {formatMoney(run.totalGross, { currency: run.currency })} · net{" "}
                  {formatMoney(run.totalNet, { currency: run.currency })}
                </span>
                <span>
                  Posting freezes these payslips permanently. Mistakes after this
                  need a correction run.
                </span>
              </span>
            ),
            confirmLabel: "Post paysheet",
          }), postAction)}
        >
          {postConfirm.dialog}
          <input type="hidden" name="payRunId" value={run.id} />
          <Button type="submit" variant="success" disabled={postPending}>
            <Lock />
            {postPending ? "Posting…" : "Post paysheet"}
          </Button>
        </form>
      ) : null}
      {next.tab ? (
        <Button nativeButton={false} render={<Link href={`/payroll/runs/${run.id}/${next.tab}`} />}>
          {next.kind === "release" ? "Go to payslips" : "Go to payments"}
        </Button>
      ) : null}
      {next.kind === "close" && canClose ? (
        <Button type="button" onClick={() => setCloseOpen(true)}>Close run</Button>
      ) : null}
      {run.status === "CLOSED" && !remittanceComplete ? (
        <Button nativeButton={false} variant="outline" render={<Link href={remittanceKitHref(run.period.periodKey)} />}>
          Go to tax payments
        </Button>
      ) : null}
    </>
  );

  return (
    <>
      <PayRunNextStepCard next={next} actions={nextActions} progress={progress} />
      <PayRunWorkspaceHeaderActions>
        <PageActionsEnd>
          {isPosted ? (
            <>
              <Link
                href={`/payroll/runs/${run.id}/payments`}
                className={cn(
                  "inline-flex min-h-10 items-center gap-1.5 px-1 text-sm font-semibold hover:underline",
                  paymentProgressClass(paymentSummary),
                )}
              >
                <Wallet className="size-3.5" />
                {paymentSummary?.prepared
                  ? `Payments (${paymentSummary.readyCount}/${paymentSummary.paymentCount})`
                  : "Prepare payments"}
              </Link>
              {canReconcile ? (
                <ReconcilePayRunButton
                  payRunId={run.id}
                  hideTrigger
                  formRef={reconcileFormRef}
                />
              ) : null}
              <OverflowMenu
                label="More pay run actions"
                items={postedOverflowItems}
              />
              {canClose ? (
                <ClosePayRunButton
                  payRunId={run.id}
                  gates={closeGates.gates}
                  open={closeOpen}
                  onOpenChange={setCloseOpen}
                  hideTrigger
                />
              ) : null}
              {canDelete ? (
                <DeletePayRunButton
                  payRunId={run.id}
                  runNumber={run.runNumber}
                  periodName={run.period.name}
                  status={run.status}
                  open={deleteOpen}
                  onOpenChange={setDeleteOpen}
                  hideTrigger
                />
              ) : null}
            </>
          ) : null}
          {canManage && !isPosted ? (
            <>
              {canManage && run.status === "DRAFT" && run.runKind !== "CORRECTION" && pendingExpenseCount > 0 ? (
                <AddExpensesToPayRunButton payRunId={run.id} count={pendingExpenseCount} />
              ) : null}
              {canRecalculate ? (
                <RecalculatePayRunButton
                  payRunId={run.id}
                  isApproved={isApproved}
                  approval={approval}
                  hideTrigger={!recalculateIsPrimary}
                  formRef={recalculateFormRef}
                />
              ) : null}
              {showDraftOverflow ? (
                <OverflowMenu
                  label="More pay run actions"
                  items={draftOverflowItems}
                />
              ) : null}
              {canDelete ? (
                <DeletePayRunButton
                  payRunId={run.id}
                  runNumber={run.runNumber}
                  periodName={run.period.name}
                  status={run.status}
                  open={deleteOpen}
                  onOpenChange={setDeleteOpen}
                  hideTrigger
                />
              ) : null}
            </>
          ) : null}
        </PageActionsEnd>
      </PayRunWorkspaceHeaderActions>

      {run.taxYearWarnings.length > 0 ? (
        <PageAlert
          severity="information"
          title="Tax year configuration"
          className="mb-4"
        >
          {run.taxYearWarnings.join(" ")}
        </PageAlert>
      ) : null}

      {postState.status === "error" ? (
        <div
          role="alert"
          className="mb-4 whitespace-pre-line border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive"
        >
          {postState.message}
        </div>
      ) : null}

      {jobNotice}
      {problems}
      {!isPosted ? <EndedContractNotice runId={run.id} payslips={run.payslips} /> : null}
      {!isPosted ? <LeftOutNotice people={leftOut} runId={run.id} canAdd={canManage && run.status === "DRAFT"} /> : null}
      {!isPosted ? dutyNotice : null}
      {(run.status === "POSTED" || run.status === "RECONCILED") && pay ? <PayRunClosingListCard status={run.status} facts={pay} /> : null}
      {totals}
      {changes}

      {isPosted ? (
        <HubPanel>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/payroll/runs/${run.id}/payslips`}
                className="text-muted-foreground hover:text-foreground hover:underline"
              >
                Payslip release
              </Link>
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
                      {run.releaseSummary.pendingCount} email
                      {run.releaseSummary.pendingCount === 1 ? "" : "s"} queued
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
                        ? ` · ${humanizeEnum(paymentSummary.latestBatchStatus)}`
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

      {run.lastRecalc || run.exports.length > 0 ? (
        <section className="grid gap-4 text-sm lg:grid-cols-3">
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
            <div className="lg:col-span-2">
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
                    {entry.uncertain ? ` · ${UNCERTAIN_EXPORT_LABEL.toLowerCase()}` : ""}
                  </li>
                ))}
              </ul>
              {run.exports.some((entry) => entry.uncertain) ? (
                <p className="mt-1 text-xs text-muted-foreground">{UNCERTAIN_EXPORT_NOTE}</p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {canManage && !isPosted && !isApproved && !isSupplemental ? (
        <PayRunDraftAdjustments
          runId={run.id}
          currency={run.currency}
          payslips={run.payslips}
        />
      ) : null}

      {isApproved || (!isPosted && isSupplemental) ? (
        <p className="text-sm text-muted-foreground">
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
                  Differences from the original run are added for you as{" "}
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
                  to bring those lines up to date.
                </>
              ) : (
                <>
                  {" "}
                  Use{" "}
                  <span className="font-medium text-foreground">
                    Add adjustment
                  </span>{" "}
                  for one-off pay or deductions, then{" "}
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
          ) : null}
        </p>
      ) : isPosted ? (
        <p className="text-sm text-muted-foreground">
          This run is posted, so its payslips can no longer change. Excluded
          employees were not posted and do not appear in official payslip
          history for this run.
        </p>
      ) : null}

      {isPosted ? (
        <details className="rounded-lg border border-border/70 bg-muted/15 px-4 py-3 text-xs text-muted-foreground">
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

      {references}
    </>
  );
}

