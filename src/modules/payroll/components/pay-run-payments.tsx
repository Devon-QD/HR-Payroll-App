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
  preparePayRunPayments,
  regeneratePayRunAllocation,
  reconcilePayRunPaymentBatch,
  releasePayRunPaymentBatch,
  resolvePayRunAllocation,
  type PayrollPaymentActionState,
} from "@/src/modules/payroll/actions/manage-payroll-payments";
import {
  PayRunDisburseFlowRail,
  PayRunDisburseNextStrip,
} from "@/src/modules/payroll/components/pay-run-disburse-flow";
import type {
  AchPaymentBatchDetailData,
  PayRunPaymentsPageData,
} from "@/src/modules/payroll/data/get-payroll-payments";
import {
  buildPayRunDisburseFlow,
  payRunDisburseNextAction,
} from "@/src/modules/payroll/lib/pay-run-disburse-flow";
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
};

export function PayRunPaymentsView({
  data,
  capabilities,
  achError = null,
}: {
  data: PayRunPaymentsPageData;
  capabilities: PayRunPaymentsCapabilities;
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

  const disburseSteps = buildPayRunDisburseFlow({
    payRunId: data.payRunId,
    status: data.status,
    paymentPrepared: paymentSummary.prepared,
    hasBankWorksheet: disburse.hasBankWorksheet,
    hasMarkedSent: disburse.hasMarkedSent,
    hasReconciled: disburse.hasReconciled,
    achExportEnabled: flags.achExportEnabled,
    activeBatchId: disburse.activeBatchId,
  });
  const disburseNext = payRunDisburseNextAction(disburseSteps);
  const needsTrackingBatch =
    disburseNext?.stepId === "sent" &&
    !disburse.activeBatchId &&
    canManualBatch;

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
    ...(flags.achExportEnabled
      ? [
          {
            key: "ach",
            label: "First Citizens file (optional)",
            href: `/payroll/runs/${data.payRunId}/ach`,
            separatorBefore: true,
          },
        ]
      : []),
  ];

  return (
    <>
      <PayRunDisburseFlowRail
        steps={disburseSteps}
        achExportEnabled={flags.achExportEnabled}
        paymentPrepared={paymentSummary.prepared}
        payRunId={data.payRunId}
      />

      {/* Tab actions live in the pay run header, not a row of their own. */}
      <PayRunWorkspaceHeaderActions>
        <PageActionsEnd>
          {capabilities.canPrepare && isPosted && !paymentSummary.prepared ? (
            <PaymentActionForm
              action={preparePayRunPayments}
              hidden={{ payRunId: data.payRunId }}
            >
              <Button type="submit">
                <Wallet />
                Prepare payments
              </Button>
            </PaymentActionForm>
          ) : null}
          {isPosted &&
          paymentSummary.prepared &&
          disburseNext?.stepId === "worksheet" &&
          capabilities.canExportFiles ? (
            <Button
              nativeButton={false}
              render={
                <Link href={`/payroll/runs/${data.payRunId}/bank-export-xlsx`} />
              }
            >
              <Download />
              Download Excel
            </Button>
          ) : null}
          {needsTrackingBatch ? (
            <PaymentActionForm
              action={createPayRunPaymentBatch}
              hidden={{ payRunId: data.payRunId, mode: "manual" }}
            >
              <Button type="submit">
                <Send />
                Create tracking batch
              </Button>
            </PaymentActionForm>
          ) : null}
          {disburseNext?.stepId === "sent" && disburse.activeBatchId ? (
            <Button
              nativeButton={false}
              render={
                <Link
                  href={`/payroll/runs/${data.payRunId}/payments/${disburse.activeBatchId}`}
                />
              }
            >
              <Send />
              Open batch to mark sent
            </Button>
          ) : null}
          {disburseNext?.stepId === "reconcile" && disburse.activeBatchId ? (
            <Button
              nativeButton={false}
              render={
                <Link
                  href={`/payroll/runs/${data.payRunId}/payments/${disburse.activeBatchId}`}
                />
              }
            >
              <CheckCircle2 />
              Open batch to reconcile
            </Button>
          ) : null}
          {isPosted && paymentSummary.prepared ? (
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
              <OverflowMenu
                label="Payment actions"
                items={preparedOverflowItems}
              />
            </>
          ) : null}
          {isPosted &&
          !paymentSummary.prepared &&
          capabilities.canExportFiles ? (
            <p className="max-w-xs text-xs text-muted-foreground sm:text-right">
              Prepare the payments first. Before that, the Excel file is only a
              preview.
            </p>
          ) : null}
        </PageActionsEnd>
      </PayRunWorkspaceHeaderActions>

      <PayRunDisburseNextStrip steps={disburseSteps} />

      <HelpHint className="mb-4">
        Once prepared, these payments stay as they are, even if someone&apos;s
        bank account changes later. Use the Excel file to pay on the
        bank&apos;s website, mark it sent when the bank confirms, then{" "}
        <Term code="RECONCILED">reconcile</Term> once the bank statement shows the payments.
        {flags.achExportEnabled && !flags.allowBatchSelfApproval ? (
          <>
            {" "}
            <Term code="ACH">ACH</Term> batches need a second person: whoever prepares a batch can’t
            also approve it.
          </>
        ) : null}
      </HelpHint>

      {!flags.bankingEnabled ? (
        <p className="mb-4 text-sm text-muted-foreground">
          Bank payments are switched off in Payroll settings, so nobody&apos;s
          bank details will be filled in here.
        </p>
      ) : null}

      {isPosted && !paymentSummary.prepared ? (
        <div
          role="status"
          className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
        >
          <p className="font-medium">Step 1 — Prepare payments</p>
          <p className="mt-1 text-muted-foreground">
            This works out who is paid, where and how much. Until you do, the
            Excel and CSV files are only a preview.
          </p>
          {capabilities.canExportFiles ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                nativeButton={false}
                size="sm"
                variant="outline"
                render={
                  <Link href={`/payroll/runs/${data.payRunId}/bank-export-xlsx`} />
                }
              >
                <Download />
                Excel (as it is now)
              </Button>
              <Button
                nativeButton={false}
                size="sm"
                variant="outline"
                render={
                  <Link href={`/payroll/runs/${data.payRunId}/bank-export`} />
                }
              >
                <Download />
                CSV (as it is now)
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}


      <HubMetricGrid columns={4} className="mb-8">
        <HubMetricTile
          label="Prepared"
          value={paymentSummary.prepared ? "Yes" : "No"}
          icon={CheckCircle2}
        />
        <HubMetricTile
          label="Payments"
          value={paymentSummary.paymentCount}
          icon={Wallet}
        />
        <HubMetricTile
          label="Waiting for a batch"
          value={paymentSummary.readyCount}
          hint="Payments not yet included in a bank batch"
          icon={CheckCircle2}
        />
        <HubMetricTile
          label="Allocated"
          value={paymentSummary.totalAllocatedLabel}
          icon={Landmark}
        />
      </HubMetricGrid>

      <section className="mb-10">
        <SectionHeading>Payment batches</SectionHeading>
        {data.batches.length === 0 ? (
          <HubEmptyState className="mt-3" message="No payment batches yet." />
        ) : (
          <div className="mt-4 overflow-x-auto">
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
        )}
      </section>

      <section>
        <SectionHeading>Employee payments</SectionHeading>
        {data.payments.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {isPosted
              ? "Payments have not been prepared for this run."
              : "Post the pay run before preparing payments."}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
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
        )}
      </section>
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

