"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Mail, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  releasePayRunPayslips,
  retryPayRunPayslipEmailDelivery,
  type PayRunFormState,
} from "@/src/modules/payroll/actions/manage-pay-run";
import type { PayslipDeliverySummary } from "@/src/modules/payroll/lib/payslip-release";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: PayRunFormState = {
  status: "idle",
  message: "",
};

function useToastState(state: PayRunFormState) {
  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
    if (state.status === "success" && state.message) {
      toast.success(state.message);
    }
  }, [state]);
}

function ReleaseButton({
  payRunId,
  unreleasedCount,
  emailOn = true,
}: {
  payRunId: string;
  unreleasedCount: number;
  emailOn?: boolean;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    releasePayRunPayslips,
    initialState, { resetOnSuccess: true },
  );
  useToastState(state);

  const disabled = pending || unreleasedCount === 0;

  return (
    <form onSubmit={formAction}>
      <input type="hidden" name="payRunId" value={payRunId} />
      <Button type="submit" variant="success" disabled={disabled}>
        <Mail />
        {pending
          ? "Releasing…"
          : unreleasedCount === 0
            ? "Payslips released"
            : emailOn
              ? "Release & email payslips"
              : "Release payslips"}
      </Button>
    </form>
  );
}

function RetryDeliveryButton({
  payRunId,
  payslipId,
  failedCount,
  skippedCount,
  label,
}: {
  payRunId: string;
  payslipId?: string;
  failedCount: number;
  skippedCount: number;
  label?: string;
}) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    retryPayRunPayslipEmailDelivery,
    initialState, { resetOnSuccess: true },
  );
  useToastState(state);

  const retryable = failedCount + skippedCount;
  const disabled = pending || retryable === 0;

  return (
    <form onSubmit={formAction}>
      <input type="hidden" name="payRunId" value={payRunId} />
      {payslipId ? (
        <input type="hidden" name="payslipId" value={payslipId} />
      ) : null}
      <Button type="submit" variant="outline" disabled={disabled}>
        <RefreshCw />
        {pending
          ? "Retrying…"
          : (label ??
            (failedCount > 0
              ? `Retry failed emails (${failedCount})`
              : skippedCount > 0
                ? `Retry skipped (${skippedCount})`
                : "Retry delivery"))}
      </Button>
    </form>
  );
}

/** Compact row-level retry for a single failed/skipped slip. */
export function RetryPayslipEmailButton({
  payRunId,
  payslipId,
}: {
  payRunId: string;
  payslipId: string;
}) {
  return (
    <RetryDeliveryButton
      payRunId={payRunId}
      payslipId={payslipId}
      failedCount={1}
      skippedCount={0}
      label="Retry email"
    />
  );
}

/**
 * Release + delivery status strip for the pay-run payslips workspace.
 * Status reflects real queue outcomes — retry never invents "sent".
 */
export function PayslipDeliveryOps({
  payRunId,
  summary,
  canManage,
}: {
  payRunId: string;
  summary: PayslipDeliverySummary;
  canManage: boolean;
}) {
  const showRetry =
    canManage && (summary.failedCount > 0 || summary.skippedCount > 0);

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-md border border-border/70 bg-muted/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-2">
        <p className="text-sm font-medium text-foreground">
          Release &amp; delivery
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {summary.unreleasedCount > 0 ? (
            <Badge variant="warning">
              {summary.unreleasedCount} unreleased
            </Badge>
          ) : summary.postedCount > 0 ? (
            <Badge variant="success">
              {summary.releasedCount}/{summary.postedCount} released
            </Badge>
          ) : (
            <Badge variant="outline">No posted slips</Badge>
          )}
          {summary.sentCount > 0 ? (
            <Badge variant="outline">{summary.sentCount} emailed</Badge>
          ) : null}
          {summary.pendingCount > 0 ? (
            <Badge variant="warning">
              {summary.pendingCount} email{summary.pendingCount === 1 ? "" : "s"} queued
            </Badge>
          ) : null}
          {summary.failedCount > 0 ? (
            <Badge variant="destructive">
              {summary.failedCount} failed
            </Badge>
          ) : null}
          {summary.skippedCount > 0 ? (
            <Badge variant="outline">{summary.skippedCount} no email</Badge>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {summary.emailOn
            ? "Emails use the secure ESS link. Status updates only after SMTP succeeds or fails — retry re-queues, it does not mark as sent."
            : "Email isn't set up, so nothing is emailed. Once released, each person can open their payslip in the app, and you can print or download any of them."}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {canManage ? (
          <ReleaseButton
            payRunId={payRunId}
            unreleasedCount={summary.unreleasedCount}
            emailOn={summary.emailOn}
          />
        ) : null}
        {showRetry ? (
          <RetryDeliveryButton
            payRunId={payRunId}
            failedCount={summary.failedCount}
            skippedCount={summary.skippedCount}
          />
        ) : null}
        <Button
          nativeButton={false}
          variant="ghost"
          size="sm"
          render={
            <Link href="/reports/payroll/payslip-delivery" />
          }
        >
          Delivery report
        </Button>
      </div>
    </div>
  );
}

/** @deprecated Prefer PayslipDeliveryOps — kept for older call sites. */
export function ReleasePayslipsButton({
  payRunId,
  unreleasedCount,
}: {
  payRunId: string;
  unreleasedCount: number;
}) {
  return (
    <ReleaseButton payRunId={payRunId} unreleasedCount={unreleasedCount} />
  );
}
