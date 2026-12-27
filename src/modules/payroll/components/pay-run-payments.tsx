"use client";

import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { humanizeEnum } from "@/src/lib/format";
import { HelpHint } from "@/src/components/ui/help-hint";
import { Term } from "@/src/components/ui/term";
import { PayRunWorkspaceHeaderActions } from "@/src/modules/payroll/components/pay-run-workspace-shell";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "@/src/components/app/link";
import {
  CheckCircle2,
  Download,
  FileText,
  Landmark,
  Send,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  ConfirmDialog,
  type ConfirmOptions,
} from "@/src/components/app/overlays/confirm-dialog";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
  HubPanel,
} from "@/src/components/layout/hub-ui";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { SectionHeading } from "@/src/components/ui/section-heading";
import {
  approvePayRunPaymentBatch,
  cancelPayRunPaymentBatch,
  createPayRunPaymentBatch,
  generatePayRunPaymentBatchFile,
  markPayRunAllocationReturned,
  markPayRunPaidByHand,
  matchPayRunPayments,
  preparePayRunPayments,
  regeneratePayRunAllocation,
  reconcilePayRunPaymentBatch,
  releasePayRunPaymentBatch,
  resolvePayRunAllocation,
  type PayrollPaymentActionState,
} from "@/src/modules/payroll/actions/manage-payroll-payments";
import { PayRunFold } from "@/src/modules/payroll/components/pay-run-fold";
import { PayRunNextStepCard } from "@/src/modules/payroll/components/pay-run-next-step-card";
import type {
  AchPaymentBatchDetailData,
  PayRunPaymentsPageData,
} from "@/src/modules/payroll/data/get-payroll-payments";
import { payRunBankSteps, unsentBankFile, type PayRunBankStep } from "@/src/modules/payroll/lib/pay-run-disburse-flow";
import { payRunNextStep } from "@/src/modules/payroll/lib/pay-run-next-step";
import type { DidStep } from "@/src/lib/who-did-what";
import type { PayRunPayFacts } from "@/src/modules/payroll/lib/pay-run-pay-facts";
import { cn } from "@/lib/utils";
import { BANK_FORMAT_UNCONFIRMED, bankFileKindLabel } from "@/src/modules/payroll/lib/bank-check-results";
import { isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";

const idle: PayrollPaymentActionState = { status: "idle", message: "" };

function statusBadgeVariant(
  status: string,
): "default" | "secondary" | "outline" | "success" | "warning" | "destructive" | "info" {
  // Shared status colours (src/lib/status-tone.ts) for the common words.
  switch (status) {
    case "READY":
    case "APPROVED":
    case "GENERATED":
    case "EXPORTED":
    case "PAID":
    case "RESOLVED":
      return "success";
    case "PENDING_APPROVAL":
    case "PENDING":
      return "info";
    case "DRAFT":
    case "CANCELLED":
      return "secondary";
    case "PAYMENT_SETUP_REQUIRED":
    case "RETURNED":
      return "warning";
    case "PAYMENT_SETUP_ERROR":
    case "REJECTED":
    case "FAILED":
      return "destructive";
    case "NOT_CONFIGURED":
      return "secondary";
    default:
      return "outline";
  }
}

/** Asked before a payment step that cannot be undone. */
type PaymentConfirm = ConfirmOptions & {
  /** Collects a reason into this form field before submitting. */
  reason?: { name: string; label: string; placeholder?: string; required?: boolean };
};

function PaymentActionForm({
  action,
  children,
  hidden,
  formRef,
  className = "inline-flex",
  confirm,
}: {
  action: (
    prev: PayrollPaymentActionState,
    formData: FormData,
  ) => Promise<PayrollPaymentActionState>;
  children: React.ReactNode;
  hidden: Record<string, string>;
  formRef?: React.RefObject<HTMLFormElement | null>;
  className?: string;
  confirm?: PaymentConfirm;
}) {
  // The message comes from the result itself: a step that works often takes its
  // own button off the page, and an effect in here would never run.
  const [, formAction, pending] = useActionState(
    async (previous: PayrollPaymentActionState, formData: FormData) => {
      const result = await action(previous, formData);
      if (result.status === "error") {
        toast.error(result.message);
      } else if (result.status === "success") {
        toast.success(result.message);
      }
      return result;
    },
    idle,
  );
  const ownRef = useRef<HTMLFormElement | null>(null);
  const confirmed = useRef(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonMissing, setReasonMissing] = useState(false);
  const reasonId = useId();

  function setFormRef(node: HTMLFormElement | null) {
    ownRef.current = node;
    if (formRef) formRef.current = node;
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (!confirm) return;
    if (confirmed.current) {
      confirmed.current = false;
      return;
    }
    event.preventDefault();
    setReasonMissing(false);
    setAsking(true);
  }

  function onConfirm() {
    if (confirm?.reason?.required && !reason.trim()) {
      setReasonMissing(true);
      return;
    }
    // Commit the reason into the hidden field before the form is read.
    flushSync(() => setAsking(false));
    confirmed.current = true;
    ownRef.current?.requestSubmit();
  }

  const { reason: reasonField, ...dialogOptions } = confirm ?? { title: "" };
  // A reason field replaces any fixed value of the same name.
  const hiddenFields = Object.entries(hidden).filter(
    ([key]) => !reasonField || key !== reasonField.name,
  );

  return (
    <form ref={setFormRef} action={formAction} onSubmit={onSubmit} className={className}>
      {hiddenFields.map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      {reasonField ? (
        <input
          type="hidden"
          name={reasonField.name}
          value={reason.trim() || hidden[reasonField.name] || ""}
        />
      ) : null}
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      {confirm ? (
        <ConfirmDialog
          {...dialogOptions}
          open={asking}
          onOpenChange={setAsking}
          onConfirm={onConfirm}
        >
          {reasonField ? (
            <div className="grid gap-1.5">
              <label htmlFor={reasonId} className="text-sm font-medium">
                {reasonField.label}
                {reasonField.required ? "" : " (optional)"}
              </label>
              <Textarea
                id={reasonId}
                value={reason}
                placeholder={reasonField.placeholder}
                aria-invalid={reasonMissing || undefined}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
              />
              {reasonMissing ? (
                <p className="text-xs text-destructive">Enter a reason first.</p>
              ) : null}
            </div>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </form>
  );
}

export type PayRunPaymentsCapabilities = {
  canPrepare: boolean;
  canCreateBatch: boolean;
  canExportFiles: boolean;
  /** Say the payments were sent. */
  canMarkSent: boolean;
  /** Match them to the bank statement. */
  canMatch: boolean;
};

const paymentsText = (count: number) => `${count} ${count === 1 ? "payment" : "payments"}`;

const BANK_STEP_TITLE = { prepare: "1. Prepare", send: "2. Send", match: "3. Match" } as const;

/** One of the three bank steps; the one to do now stands out. */
function BankStepBox({ step, children }: { step: PayRunBankStep; children: React.ReactNode }) {
  return (
    <li
      data-step={step.id}
      data-state={step.state}
      aria-current={step.state === "current" ? "step" : undefined}
      className={cn("flex min-w-0 flex-col gap-2 rounded-xl border p-4", step.state === "current" ? "border-2 border-primary" : "border-border")}
    >
      <h3 className={cn("flex items-center gap-2 text-sm font-semibold", step.state === "todo" ? "text-muted-foreground" : "text-heading")}>
        {step.state === "done" ? <CheckCircle2 aria-hidden className="size-5 text-success" /> : null}
        {BANK_STEP_TITLE[step.id]}
        <span className="sr-only">{step.state === "done" ? " (done)" : step.state === "current" ? " (next)" : " (later)"}</span>
      </h3>
      {children}
    </li>
  );
}

export function PayRunPaymentsView({
  data,
  pay,
  month,
  people,
  capabilities,
  progress = null,
  achError = null,
}: {
  data: PayRunPaymentsPageData;
  /** The bank and the payslips, once posted: they decide the next step. */
  pay: PayRunPayFacts | null;
  /** For the finish: "January 2027", and who did each step. */
  month: string;
  people: readonly DidStep[];
  capabilities: PayRunPaymentsCapabilities;
  /** The seven steps (server-rendered). */
  progress?: React.ReactNode;
  achError?: string | null;
}) {
  const { paymentSummary, flags, disburse } = data;
  const isPosted = isPayRunPosted(data.status);
  const manualBatchFormRef = useRef<HTMLFormElement>(null);
  const canManualBatch =
    isPosted &&
    paymentSummary.prepared &&
    capabilities.canCreateBatch &&
    flags.manualPaymentEnabled;

  const [prepare, send, match] = payRunBankSteps({
    status: data.status,
    prepared: paymentSummary.prepared,
    markedSent: disburse.hasMarkedSent,
    matched: disburse.hasReconciled,
  }) as [PayRunBankStep, PayRunBankStep, PayRunBankStep];
  const closed = data.status === "CLOSED";
  const bankFile = closed ? null : unsentBankFile(data.batches);
  const toFix = paymentSummary.setupRequiredCount + paymentSummary.errorCount;
  const next = isPosted ? payRunNextStep({ status: data.status, groups: [], pay, month, people }) : null;

  useEffect(() => {
    if (achError?.trim()) {
      toast.error(achError);
    }
  }, [achError]);

  const preparedOverflowItems: OverflowMenuItem[] = [
    ...(canManualBatch
      ? [
          {
            key: "manual-batch",
            label: "Create tracking batch",
            onSelect: () => manualBatchFormRef.current?.requestSubmit(),
          },
        ]
      : []),
    ...(capabilities.canExportFiles
      ? [
          {
            key: "bank-csv",
            label: "Bank CSV",
            href: `/payroll/runs/${data.payRunId}/bank-export`,
            separatorBefore: canManualBatch,
          },
          {
            key: "bank-xlsx",
            label: "Download Excel (bank entry)",
            href: `/payroll/runs/${data.payRunId}/bank-export-xlsx`,
          },
        ]
      : []),
  ];

  const words = "text-sm text-muted-foreground";
  return (
    <>
      <PayRunWorkspaceHeaderActions>
        <PageActionsEnd>
          {isPosted && paymentSummary.prepared && (canManualBatch || capabilities.canExportFiles) ? (
            <>
              {canManualBatch ? (
                <PaymentActionForm
                  action={createPayRunPaymentBatch}
                  hidden={{ payRunId: data.payRunId, mode: "manual" }}
                  formRef={manualBatchFormRef}
                  className="hidden"
                >
                  <button type="submit" hidden />
                </PaymentActionForm>
              ) : null}
              <OverflowMenu label="Payment actions" items={preparedOverflowItems} />
            </>
          ) : null}
        </PageActionsEnd>
      </PayRunWorkspaceHeaderActions>

      {next ? (
        <PayRunNextStepCard
          next={next}
          actions={
            next.kind === "release" ? (
              <Button nativeButton={false} render={<Link href={`/payroll/runs/${data.payRunId}/payslips`} />}>Go to payslips</Button>
            ) : next.kind === "close" ? (
              <Button nativeButton={false} render={<Link href={`/payroll/runs/${data.payRunId}`} />}>Go to the overview</Button>
            ) : null
          }
          progress={progress}
        >
          <ol aria-label="Payment steps" data-testid="bank-steps" className="grid gap-3 px-4 pb-4 sm:px-5 md:grid-cols-3">
            <BankStepBox step={prepare}>
              {paymentSummary.prepared ? (
                <>
                  <p className={words}>{paymentSummary.paymentCount} {paymentSummary.paymentCount === 1 ? "person" : "people"} · {paymentSummary.totalAllocatedLabel} in all</p>
                  {paymentSummary.sentOnLabel ? (
                    <p className={words}>This is net pay plus {paymentSummary.sentOnLabel} taken from pay and sent on, for example to a credit union.</p>
                  ) : null}
                  {toFix > 0 ? (
                    <p className="text-sm text-destructive">{toFix} {toFix === 1 ? "needs" : "need"} bank details fixed. See the list below.</p>
                  ) : null}
                </>
              ) : (
                <>
                  <p className={words}>Work out who is paid, where and how much. They then stay as they are, even if someone&apos;s bank account changes later.</p>
                  {prepare.state === "current" && capabilities.canPrepare ? (
                    <PaymentActionForm action={preparePayRunPayments} hidden={{ payRunId: data.payRunId }} className="mt-auto flex">
                      <Button type="submit" className="w-full"><Wallet />Prepare payments</Button>
                    </PaymentActionForm>
                  ) : null}
                </>
              )}
            </BankStepBox>
            <BankStepBox step={send}>
              {send.state === "done" ? (
                <p className={words}>{pay?.sentBy ? `Marked as sent by ${pay.sentBy}.` : "Marked as sent."}</p>
              ) : closed ? (
                <p className={words}>Not marked as sent before the run was closed.</p>
              ) : bankFile ? (
                <>
                  <p className={words}>A First Citizens file was made for this run. Finish it there, or cancel it to pay by hand.</p>
                  {send.state === "current" ? (
                    <Button nativeButton={false} className="mt-auto w-full" render={<Link href={bankFile.viewHref} />}>Open the bank file</Button>
                  ) : null}
                </>
              ) : (
                <>
                  <p className={words}>Download the list, enter it on the bank&apos;s website, then come back and say it is done. Paying by hand needs no second approval.</p>
                  {send.state === "current" ? (
                    <div className="mt-auto grid gap-2">
                      {capabilities.canExportFiles ? (
                        <Button nativeButton={false} variant="outline" className="w-full" render={<Link href={`/payroll/runs/${data.payRunId}/bank-export-xlsx`} />}>
                          <Download />Download the payment list
                        </Button>
                      ) : null}
                      {canManualBatch && capabilities.canMarkSent ? (
                        <PaymentActionForm
                          action={markPayRunPaidByHand}
                          hidden={{ payRunId: data.payRunId }}
                          className="flex"
                          confirm={{
                            title: "Have you paid everyone at the bank?",
                            description: "Say yes only once the bank's website has accepted the payments. They can't be changed here after this.",
                            confirmLabel: "Yes, they are sent",
                            cancelLabel: "Not yet",
                          }}
                        >
                          <Button type="submit" className="w-full"><Send />I&apos;ve paid everyone</Button>
                        </PaymentActionForm>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </BankStepBox>
            <BankStepBox step={match}>
              {match.state === "done" ? (
                <p className={words}>Matched to the bank statement.</p>
              ) : closed ? (
                <p className={words}>Not matched before the run was closed.</p>
              ) : (
                <>
                  <p className={words}>When the payments show on the bank statement, say so here. You can close the run without this.</p>
                  {match.state === "current" && capabilities.canMatch && !bankFile ? (
                    <PaymentActionForm
                      action={matchPayRunPayments}
                      hidden={{ payRunId: data.payRunId }}
                      className="mt-auto flex"
                      confirm={{
                        title: "Do they all match?",
                        description: "Do this once the bank statement shows every payment on this run.",
                        confirmLabel: "Yes, they match",
                        cancelLabel: "Not yet",
                      }}
                    >
                      <Button type="submit" variant="outline" className="w-full"><CheckCircle2 />They all match</Button>
                    </PaymentActionForm>
                  ) : null}
                </>
              )}
            </BankStepBox>
          </ol>
        </PayRunNextStepCard>
      ) : (
        <p className="text-sm text-muted-foreground">Payments start once the run is posted.</p>
      )}

      {!flags.bankingEnabled ? (
        <p className="text-sm text-muted-foreground">
          Bank payments are switched off in Payroll settings, so nobody&apos;s
          bank details will be filled in here.
        </p>
      ) : null}

      {data.batches.length > 0 ? (
        <PayRunFold title="Bank records" testId="bank-records" open={bankFile != null} hint={`${data.batches.length} made for this run`}>
          <div className="overflow-x-auto px-4 pb-3 sm:px-5">
            <table className="phone-cards w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Batch</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Bank file format</th>
                  <th className="py-2 pr-4 font-medium">Payments</th>
                  <th className="py-2 pr-4 font-medium">Total</th>
                  <th className="py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.batches.map((batch) => (
                  <tr key={batch.id} className="border-b border-border/60">
                    <td className="py-2.5 pr-4 font-medium">
                      {batch.batchNumber}
                      <WhoDidWhat stacked className="mt-1 font-normal" steps={batch.people} />
                    </td>
                    <td data-label="Status" className="py-2.5 pr-4">
                      <Badge variant={statusBadgeVariant(batch.status)}>
                        {humanizeEnum(batch.status)}
                      </Badge>
                    </td>
                    <td data-label="Bank file format" className="py-2.5 pr-4">
                      {batch.profileName}
                      {batch.isPlaceholder ? (
                        <span className="ml-1 text-xs text-muted-foreground">
                          ({BANK_FORMAT_UNCONFIRMED.toLowerCase()})
                        </span>
                      ) : null}
                    </td>
                    <td data-label="Payments" className="py-2.5 pr-4">{batch.detailCount}</td>
                    <td data-label="Total" className="py-2.5 pr-4">{batch.controlTotalLabel}</td>
                    <td data-label="Actions" className="py-2.5">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          nativeButton={false}
                          size="sm"
                          variant="outline"
                          render={<Link href={batch.viewHref} />}
                        >
                          View
                        </Button>
                        {batch.downloadHref ? (
                          <Button
                            nativeButton={false}
                            size="sm"
                            variant="outline"
                            render={<Link href={batch.downloadHref} />}
                          >
                            <Download />
                            Download
                          </Button>
                        ) : null}
                        {batch.status !== "CANCELLED" ? (
                          <Button
                            nativeButton={false}
                            size="sm"
                            variant="outline"
                            render={<Link href={batch.fcbWorksheetHref} />}
                          >
                            <Download />
                            FCB worksheet
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PayRunFold>
      ) : null}

      {data.payments.length > 0 ? (
        <PayRunFold
          title={`The ${paymentsText(data.payments.length)}`}
          testId="run-payments"
          open={toFix > 0}
          hint={toFix > 0 ? `${toFix} to fix` : "Names, amounts and how each is paid"}
        >
          <div className="overflow-x-auto px-4 pb-3 sm:px-5">
            <table className="phone-cards w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">Employee</th>
                  <th className="py-2 pr-4 font-medium">Method</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Net</th>
                  <th className="py-2 pr-4 font-medium">Allocated</th>
                  <th className="py-2 font-medium">Lines</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.map((payment) => (
                  <tr key={payment.id} className="border-b border-border/60">
                    <td className="py-2.5 pr-4">
                      <div className="font-medium">{payment.employeeName}</div>
                      <div className="text-xs text-muted-foreground">
                        {payment.employeeNumber}
                      </div>
                      {payment.setupErrorMessage ? (
                        <div className="mt-1 text-xs text-destructive">
                          {payment.setupErrorMessage}
                        </div>
                      ) : null}
                    </td>
                    <td data-label="Method" className="py-2.5 pr-4">{humanizeEnum(payment.paymentMethod)}</td>
                    <td data-label="Status" className="py-2.5 pr-4">
                      <Badge
                        variant={statusBadgeVariant(payment.paymentStatus)}
                      >
                        {humanizeEnum(payment.paymentStatus)}
                      </Badge>
                    </td>
                    <td data-label="Net" className="py-2.5 pr-4">{payment.netPayLabel}</td>
                    <td data-label="Allocated" className="py-2.5 pr-4">{payment.allocatedLabel}</td>
                    <td data-label="Lines" className="py-2.5">{payment.allocationCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PayRunFold>
      ) : null}

      {isPosted && flags.achExportEnabled && paymentSummary.prepared ? (
        <PayRunFold title="Use a bank upload file instead" hint="First Citizens only">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
            <p className="max-w-prose text-sm text-muted-foreground">
              Makes a file to upload at First Citizens in place of typing the payments in.
              {flags.allowBatchSelfApproval ? "" : " A second person has to approve it."}
            </p>
            <Button nativeButton={false} variant="outline" render={<Link href={`/payroll/runs/${data.payRunId}/ach`} />}>
              <Landmark />Open the First Citizens file
            </Button>
          </div>
        </PayRunFold>
      ) : null}
    </>
  );
}

export type AchPaymentBatchCapabilities = {
  canApprove: boolean;
  canGenerate: boolean;
  canCancel: boolean;
  canRelease: boolean;
  canReconcile: boolean;
  canManageReturns: boolean;
};

export function AchPaymentBatchDetailView({
  batch,
  capabilities,
}: {
  batch: AchPaymentBatchDetailData;
  capabilities: AchPaymentBatchCapabilities;
}) {
  const generateFormRef = useRef<HTMLFormElement>(null);
  const releaseFormRef = useRef<HTMLFormElement>(null);
  const reconcileFormRef = useRef<HTMLFormElement>(null);
  const cancelFormRef = useRef<HTMLFormElement>(null);

  const showApprove = capabilities.canApprove && batch.canApprove;
  const showGenerate = capabilities.canGenerate && batch.canGenerate;
  const showRelease = capabilities.canRelease && batch.canRelease;
  const showReconcile = capabilities.canReconcile && batch.canReconcile;
  const showCancel = capabilities.canCancel && batch.canCancel;
  const showDownload = Boolean(batch.downloadHref);
  const isManualAdapter =
    batch.profile.adapterKind === "MANUAL_REGISTER" ||
    batch.profile.adapterKind === "FIRST_CITIZENS_MANUAL_WORKSHEET";

  // Disburse narrative priority: approve → mark sent → reconcile → worksheet/download → generate
  const primaryKind = showApprove
    ? "approve"
    : showRelease
      ? "sent"
      : showReconcile
        ? "reconcile"
        : showDownload
          ? "download"
          : showGenerate
            ? "generate"
            : null;

  const overflowItems: OverflowMenuItem[] = [
    ...(showGenerate && primaryKind !== "generate"
      ? [
          {
            key: "generate",
            label: "Generate file",
            onSelect: () => generateFormRef.current?.requestSubmit(),
          },
        ]
      : []),
    ...(showRelease && primaryKind !== "sent"
      ? [
          {
            key: "sent",
            label: "Mark sent",
            onSelect: () => releaseFormRef.current?.requestSubmit(),
          },
        ]
      : []),
    ...(showReconcile && primaryKind !== "reconcile"
      ? [
          {
            key: "reconcile",
            label: "Mark reconciled",
            onSelect: () => reconcileFormRef.current?.requestSubmit(),
          },
        ]
      : []),
    ...(showDownload && primaryKind !== "download"
      ? [
          {
            key: "download",
            label: "Download file",
            href: batch.downloadHref!,
          },
        ]
      : []),
    ...(batch.status !== "CANCELLED"
      ? [
          {
            key: "fcb-worksheet",
            label: "First Citizens worksheet",
            href: batch.fcbWorksheetHref,
          },
        ]
      : []),
    {
      key: "payments",
      label: "Back to Payments",
      href: `/payroll/runs/${batch.payRun.id}/payments`,
      separatorBefore: true,
    },
    {
      key: "excel",
      label: "Download Excel (bank entry)",
      href: `/payroll/runs/${batch.payRun.id}/bank-export-xlsx`,
    },
    ...(showCancel
      ? [
          {
            key: "cancel",
            label: "Cancel batch",
            onSelect: () => cancelFormRef.current?.requestSubmit(),
            destructive: true,
            separatorBefore: true,
          },
        ]
      : []),
  ];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="font-mono text-xs font-semibold tracking-tight text-muted-foreground">
            {batch.batchNumber}
          </p>
          <SectionHeading>{batch.profile.name}</SectionHeading>
          <p className="text-sm text-muted-foreground">
            {batch.profile.isPlaceholder
              ? `${BANK_FORMAT_UNCONFIRMED} · `
              : ""}
            {batch.detailCount} {batch.detailCount === 1 ? "payment" : "payments"} · {batch.controlTotalLabel}
            {isManualAdapter ? " · entered at the bank by hand" : ""}
          </p>
        </div>
        <PageActionsEnd>
          {showApprove ? (
            <PaymentActionForm
              action={approvePayRunPaymentBatch}
              confirm={{
                title: "Approve this payment batch?",
                description: `${batch.detailCount} payments · ${batch.controlTotalLabel}. Check the lines below match the paysheet before approving.`,
                confirmLabel: "Approve batch",
              }}
              hidden={{
                batchId: batch.id,
                payRunId: batch.payRun.id,
              }}
            >
              <Button type="submit" variant="success">
                <CheckCircle2 />
                Approve batch
              </Button>
            </PaymentActionForm>
          ) : null}
          {showRelease ? (
            <PaymentActionForm
              action={releasePayRunPaymentBatch}
              confirm={{
                title: "Mark this batch sent to the bank?",
                description: "Do this once the file or worksheet has been submitted to the bank. The batch can no longer be changed.",
                confirmLabel: "Mark sent",
              }}
              hidden={{
                batchId: batch.id,
                payRunId: batch.payRun.id,
              }}
              formRef={primaryKind === "sent" ? undefined : releaseFormRef}
              className={primaryKind === "sent" ? "inline-flex" : "hidden"}
            >
              {primaryKind === "sent" ? (
                <Button type="submit">
                  <Send />
                  Mark sent
                </Button>
              ) : (
                <button type="submit" hidden />
              )}
            </PaymentActionForm>
          ) : null}
          {showReconcile ? (
            <PaymentActionForm
              action={reconcilePayRunPaymentBatch}
              confirm={{
                title: "Mark this batch reconciled?",
                description: "Do this once the bank statement shows every payment in this batch.",
                confirmLabel: "Mark reconciled",
              }}
              hidden={{
                batchId: batch.id,
                payRunId: batch.payRun.id,
              }}
              formRef={
                primaryKind === "reconcile" ? undefined : reconcileFormRef
              }
              className={
                primaryKind === "reconcile" ? "inline-flex" : "hidden"
              }
            >
              {primaryKind === "reconcile" ? (
                <Button type="submit" variant="success">
                  <CheckCircle2 />
                  Mark reconciled
                </Button>
              ) : (
                <button type="submit" hidden />
              )}
            </PaymentActionForm>
          ) : null}
          {primaryKind === "download" && batch.downloadHref ? (
            <Button
              nativeButton={false}
              render={<Link href={batch.downloadHref} />}
            >
              <Download />
              Download
            </Button>
          ) : null}
          {showGenerate ? (
            <PaymentActionForm
              action={generatePayRunPaymentBatchFile}
              hidden={{
                batchId: batch.id,
                payRunId: batch.payRun.id,
              }}
              formRef={
                primaryKind === "generate" ? undefined : generateFormRef
              }
              className={
                primaryKind === "generate" ? "inline-flex" : "hidden"
              }
            >
              {primaryKind === "generate" ? (
                <Button type="submit" variant="outline">
                  <FileText />
                  Generate file
                </Button>
              ) : (
                <button type="submit" hidden />
              )}
            </PaymentActionForm>
          ) : null}
          {showCancel ? (
            <PaymentActionForm
              action={cancelPayRunPaymentBatch}
              confirm={{
                title: "Cancel this payment batch?",
                description: "The payments go back to ready, so they can be put in a new batch.",
                confirmLabel: "Cancel batch",
                cancelLabel: "Go back",
                tone: "destructive",
                reason: { name: "reason", label: "Why is it being cancelled?", required: true },
              }}
              hidden={{
                batchId: batch.id,
                payRunId: batch.payRun.id,
              }}
              formRef={cancelFormRef}
              className="hidden"
            >
              <button type="submit" hidden />
            </PaymentActionForm>
          ) : null}
          <OverflowMenu label="Batch actions" items={overflowItems} />
        </PageActionsEnd>
      </div>

      <p className="mb-4 text-sm text-muted-foreground">
        Enter these payments on the bank&apos;s website from the{" "}
        <Link
          href={`/payroll/runs/${batch.payRun.id}/bank-export-xlsx`}
          className="underline underline-offset-2"
        >
          Excel file
        </Link>{" "}
        or the First Citizens worksheet. Choose <strong>Mark sent</strong> once the
        bank confirms, then reconcile when the payments show on the statement.
      </p>

      {batch.approvalBlockedReason ? (
        <div
          role="status"
          className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
        >
          <p className="font-medium">Approval blocked</p>
          <p className="mt-1 text-muted-foreground">
            {batch.approvalBlockedReason}
          </p>
        </div>
      ) : null}

      {batch.importDisabledReason ? (
        <div
          role="status"
          className="mb-4 rounded-md border border-border/70 bg-muted/30 px-4 py-3 text-sm"
        >
          <p className="font-medium">
            First Citizens import file unavailable
          </p>
          <p className="mt-1 text-muted-foreground">
            {batch.importDisabledReason} Use the{" "}
            <strong>First Citizens worksheet</strong> or the Excel file to enter the
            payments on the bank&apos;s website.
          </p>
        </div>
      ) : null}

      <WhoDidWhat className="mb-4" steps={batch.people} />

      <HubMetricGrid columns={4} className="mb-8">
        <HubPanel>
          <p className="text-xs text-muted-foreground">Status</p>
          <div className="mt-2">
            <Badge variant={statusBadgeVariant(batch.status)}>
              {humanizeEnum(batch.status)}
            </Badge>
          </div>
        </HubPanel>
        <HubMetricTile
          label="How it is paid"
          value={bankFileKindLabel(batch.profile.adapterKind)}
          hint={batch.profile.isPlaceholder ? BANK_FORMAT_UNCONFIRMED : undefined}
          icon={Landmark}
        />
        <HubMetricTile
          label="File"
          value={batch.fileName ?? "Not generated"}
          icon={FileText}
        />
        <HubMetricTile
          label="Payments"
          value={batch.detailCount}
          hint={batch.controlTotalLabel}
          icon={Wallet}
        />
      </HubMetricGrid>

      {batch.checks ? (
        <section className="mb-8" data-testid="bank-checks">
          <SectionHeading>Checks</SectionHeading>
          <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
            {batch.checks.figures.map((figure) => (
              <div key={figure.label}>
                <dt className="text-xs text-muted-foreground">{figure.label}</dt>
                <dd className="mt-0.5 text-sm font-medium tabular-nums">{figure.value}</dd>
              </div>
            ))}
          </dl>
          {batch.checks.problems.length > 0 ? (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-destructive">
              {batch.checks.problems.map((problem) => <li key={problem}>{problem}</li>)}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">No problems found.</p>
          )}
          {batch.checks.notes.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {batch.checks.notes.map((note) => <li key={note}>{note}</li>)}
            </ul>
          ) : null}
        </section>
      ) : null}

      <section>
        <SectionHeading>Payments in this batch</SectionHeading>
        <div className="mt-4 overflow-x-auto">
          <table className="phone-cards w-full min-w-[48rem] text-left text-sm">
            <thead>
              <tr className="border-b text-xs text-muted-foreground">
                <th className="py-2 pr-4 font-medium">#</th>
                <th className="py-2 pr-4 font-medium">Employee</th>
                <th className="py-2 pr-4 font-medium">Bank</th>
                <th className="py-2 pr-4 font-medium">Account</th>
                <th className="py-2 pr-4 font-medium">Kind</th>
                <th className="py-2 pr-4 font-medium">Amount</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {batch.details.map((detail) => {
                const canReturn =
                  capabilities.canManageReturns &&
                  (detail.allocationStatus === "EXPORTED" ||
                    detail.allocationStatus === "INCLUDED_IN_BATCH" ||
                    detail.allocationStatus === "READY" ||
                    detail.allocationStatus === "PAID");
                const canResolve =
                  capabilities.canManageReturns &&
                  !detail.isResolved &&
                  (detail.allocationStatus === "RETURNED" ||
                    detail.allocationStatus === "REJECTED" ||
                    detail.allocationStatus === "FAILED");

                return (
                  <tr key={detail.id} className="border-b border-border/60">
                    <td className="py-2.5 pr-4">{detail.sequence}</td>
                    <td data-label="Employee" className="py-2.5 pr-4">
                      <div className="font-medium">{detail.employeeName}</div>
                      <div className="text-xs text-muted-foreground">
                        {detail.employeeNumber}
                      </div>
                    </td>
                    <td data-label="Bank" className="py-2.5 pr-4">{detail.bankName}</td>
                    <td data-label="Account" className="py-2.5 pr-4 font-mono text-xs">
                      {detail.accountNumberMasked}
                    </td>
                    <td data-label="Kind" className="py-2.5 pr-4">{humanizeEnum(detail.allocationKind)}</td>
                    <td data-label="Amount" className="py-2.5 pr-4">{detail.amountLabel}</td>
                    <td data-label="Status" className="py-2.5 pr-4">
                      <Badge
                        variant={statusBadgeVariant(detail.allocationStatus)}
                      >
                        {humanizeEnum(detail.allocationStatus)}
                      </Badge>
                      {detail.returnCode || detail.returnReason ? (
                        <p className="mt-1 max-w-[12rem] text-xs text-muted-foreground">
                          {[detail.returnCode, detail.returnReason]
                            .filter(Boolean)
                            .join(" — ")}
                          {detail.returnedAmountLabel
                            ? ` · ${detail.returnedAmountLabel}`
                            : ""}
                        </p>
                      ) : null}
                      {detail.resolutionNote ? (
                        <p className="mt-1 max-w-[12rem] text-xs text-muted-foreground">
                          {detail.resolutionNote}
                        </p>
                      ) : null}
                    </td>
                    <td data-label="Actions" className="py-2.5">
                      <div className="flex flex-col gap-2">
                        {canReturn ? (
                          <>
                            <PaymentActionForm
                              action={markPayRunAllocationReturned}
                              confirm={{
                                title: `Mark ${detail.employeeName}'s payment returned?`,
                                description: `${detail.amountLabel} to ${detail.bankName} ${detail.accountNumberMasked}.`,
                                confirmLabel: "Mark returned",
                                tone: "destructive",
                                reason: {
                                  name: "returnReason",
                                  label: "Bank's reason or return code",
                                  required: true,
                                },
                              }}
                              hidden={{
                                allocationId: detail.allocationId,
                                payRunId: batch.payRun.id,
                                batchId: batch.id,
                                outcome: "RETURNED",
                              }}
                            >
                              <Button type="submit" size="sm" variant="outline">
                                Mark returned
                              </Button>
                            </PaymentActionForm>
                            <PaymentActionForm
                              action={markPayRunAllocationReturned}
                              confirm={{
                                title: `Mark ${detail.employeeName}'s payment rejected?`,
                                description: `${detail.amountLabel} to ${detail.bankName} ${detail.accountNumberMasked}.`,
                                confirmLabel: "Mark rejected",
                                tone: "destructive",
                                reason: {
                                  name: "returnReason",
                                  label: "Bank's reason or return code",
                                  required: true,
                                },
                              }}
                              hidden={{
                                allocationId: detail.allocationId,
                                payRunId: batch.payRun.id,
                                batchId: batch.id,
                                outcome: "REJECTED",
                              }}
                            >
                              <Button type="submit" size="sm" variant="outline">
                                Mark rejected
                              </Button>
                            </PaymentActionForm>
                          </>
                        ) : null}
                        {canResolve ? (
                          <>
                            <PaymentActionForm
                              action={resolvePayRunAllocation}
                              confirm={{
                                title: `Resolve ${detail.employeeName}'s returned payment?`,
                                description: "Use this when the person was paid another way, or the return needs no new payment.",
                                confirmLabel: "Resolve",
                                reason: {
                                  name: "resolutionNote",
                                  label: "How was it resolved?",
                                  placeholder: "For example: paid by cheque 1043 on 16 Dec",
                                  required: true,
                                },
                              }}
                              hidden={{
                                allocationId: detail.allocationId,
                                payRunId: batch.payRun.id,
                                batchId: batch.id,
                                resolutionNote:
                                  "Resolved as manual payment / acknowledged.",
                              }}
                            >
                              <Button type="submit" size="sm" variant="outline">
                                Resolve
                              </Button>
                            </PaymentActionForm>
                            <PaymentActionForm
                              action={regeneratePayRunAllocation}
                              confirm={{
                                title: `Pay ${detail.employeeName} again?`,
                                description: `This creates a new ${detail.amountLabel} payment, ready for the next batch, to the bank account on file today. Fix their bank details first if they are wrong.`,
                                confirmLabel: "Create new payment",
                                reason: { name: "note", label: "Note" },
                              }}
                              hidden={{
                                allocationId: detail.allocationId,
                                payRunId: batch.payRun.id,
                                batchId: batch.id,
                                note: "Payment made again to replace the earlier one.",
                              }}
                            >
                              <Button type="submit" size="sm">
                                Regenerate
                              </Button>
                            </PaymentActionForm>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

