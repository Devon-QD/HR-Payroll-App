"use server";

import { humanizeEnum } from "@/src/lib/format";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { checkPayrollApprover } from "@/src/modules/approvals/services/payroll-approval-guard";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import {
  ALL_PAYMENTS_IN_A_BATCH,
  NO_BANK_PAYMENTS_READY,
  approveAchPaymentBatch,
  cancelAchPaymentBatch,
  createAchPaymentBatch,
  generateAchPaymentBatchFile,
  markAchPaymentBatchReconciled,
  markAchPaymentBatchReleased,
} from "@/src/modules/payroll/services/ach-payment-batch";
import {
  notifyAchBatchApproved,
  notifyAchBatchFileGenerated,
  notifyAchBatchPendingApproval,
} from "@/src/modules/payroll/services/notify-payroll-events";
import { reconcilePayRun } from "@/src/modules/payroll/actions/manage-pay-run";
import { isPaidByHand, unsentBankFile } from "@/src/modules/payroll/lib/pay-run-disburse-flow";
import { preparePayrollPaymentsForPayRun } from "@/src/modules/payroll/services/prepare-payroll-payments";

export type PayrollPaymentActionState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export async function preparePayRunPayments(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_batches.prepare",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const audit = await getAuditRequestMetadata();
  const result = await preparePayrollPaymentsForPayRun({
    payRunId,
    actorUserId: actor.actor.userId,
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  revalidatePath(`/payroll/runs/${payRunId}`);
  revalidatePath(`/payroll/runs/${payRunId}/payments`);

  if (result.alreadyPrepared) {
    return {
      status: "success",
      message: `Payments already prepared (${result.summary.paymentCount} payment${result.summary.paymentCount === 1 ? "" : "s"}, ${result.summary.readyCount} ready).`,
    };
  }

  return {
    status: "success",
    message: `Prepared ${result.summary.paymentCount} payment${result.summary.paymentCount === 1 ? "" : "s"} (${result.summary.readyCount} ready).`,
  };
}

export async function createPayRunPaymentBatch(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_batches.prepare",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const payRunId = textValue(formData, "payRunId");
  const mode = textValue(formData, "mode"); // "ach" | "manual"
  const profileId = textValue(formData, "bankExportProfileId");

  if (!payRunId) {
    return { status: "error", message: "Something went wrong opening this pay run. Refresh the page and try again." };
  }

  const audit = await getAuditRequestMetadata();
  const result = await createAchPaymentBatch({
    payRunId,
    actorUserId: actor.actor.userId,
    bankExportProfileId: profileId || null,
    preferManualRegister: mode === "manual",
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  revalidatePath(`/payroll/runs/${payRunId}`);
  revalidatePath(`/payroll/runs/${payRunId}/payments`);
  revalidatePath(`/payroll/runs/${payRunId}/payments/${result.data.batchId}`);

  if (result.data.status === "PENDING_APPROVAL") {
    const run = await prisma.payRun.findUnique({
      where: { id: payRunId },
      select: { organizationId: true },
    });
    if (run) {
      await notifyAchBatchPendingApproval({
        organizationId: run.organizationId,
        payRunId,
        batchId: result.data.batchId,
        batchNumber: result.data.batchNumber,
        actorUserId: actor.actor.userId,
      });
    }
  }

  return {
    status: "success",
    message: `Created batch ${result.data.batchNumber} (${result.data.detailCount} lines, ${result.data.controlTotalAmount.toFixed(2)}).`,
  };
}

export async function approvePayRunPaymentBatch(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_batches.approve",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }
  // Who may approve (and maker-checker) comes from Settings → Approval routes.

  // Step-up: ACH batch approval needs MFA within the last 15 minutes.
  const stepUp = await requireRecentMfa();
  if (!stepUp.ok) {
    return { status: "error", message: stepUp.message };
  }

  const batchId = textValue(formData, "batchId");
  const payRunId = textValue(formData, "payRunId");

  if (!batchId) {
    return { status: "error", message: "Something went wrong opening this payment batch. Refresh the page and try again." };
  }

  const pending = await prisma.achPaymentBatch.findUnique({
    where: { id: batchId, organizationId: (await getSessionOrganizationId()) ?? "" },
    select: { organizationId: true, preparedByUserId: true },
  });
  if (!pending) {
    return { status: "error", message: "We couldn't find this payment batch. It may have been deleted — refresh the page." };
  }
  const approver = await checkPayrollApprover({
    organizationId: pending.organizationId,
    processKey: "payroll:payment_batch",
    actor: { userId: actor.actor.userId, employeeId: actor.actor.employeeId, permissions: actor.actor.permissions },
    preparerUserIds: [pending.preparedByUserId],
  });
  if (!approver.ok) {
    return { status: "error", message: approver.message };
  }

  const audit = await getAuditRequestMetadata();
  const result = await approveAchPaymentBatch({
    batchId,
    actorUserId: actor.actor.userId,
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  const batch = await prisma.achPaymentBatch.findUnique({
    where: { id: batchId },
    select: {
      batchNumber: true,
      preparedByUserId: true,
      payRunId: true,
      organizationId: true,
    },
  });
  if (batch) {
    await notifyAchBatchApproved({
      organizationId: batch.organizationId,
      batchId,
      batchNumber: batch.batchNumber,
      payRunId: payRunId || batch.payRunId,
      preparedByUserId: batch.preparedByUserId,
      actorUserId: actor.actor.userId,
    });
  }

  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}`);
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
    revalidatePath(`/payroll/runs/${payRunId}/payments/${batchId}`);
  }

  return {
    status: "success",
    message: "Payment batch approved.",
  };
}

export async function generatePayRunPaymentBatchFile(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_batches.export",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const batchId = textValue(formData, "batchId");
  const payRunId = textValue(formData, "payRunId");

  if (!batchId || !payRunId) {
    return { status: "error", message: "Something went wrong opening this payment batch. Refresh the page and try again." };
  }

  const run = await prisma.payRun.findUnique({
    where: { id: payRunId, organizationId: (await getSessionOrganizationId()) ?? "" },
    select: { runNumber: true },
  });
  if (!run) {
    return { status: "error", message: "We couldn't find this pay run. It may have been deleted — refresh the page." };
  }

  const audit = await getAuditRequestMetadata();
  const result = await generateAchPaymentBatchFile({
    batchId,
    actorUserId: actor.actor.userId,
    runNumber: run.runNumber,
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  const runOrg = await prisma.payRun.findUnique({
    where: { id: payRunId },
    select: { organizationId: true },
  });
  const batchMeta = await prisma.achPaymentBatch.findUnique({
    where: { id: batchId },
    select: { batchNumber: true },
  });
  if (runOrg && batchMeta) {
    await notifyAchBatchFileGenerated({
      organizationId: runOrg.organizationId,
      payRunId,
      batchId,
      batchNumber: batchMeta.batchNumber,
      fileName: result.data.fileName,
      actorUserId: actor.actor.userId,
    });
  }

  revalidatePath(`/payroll/runs/${payRunId}`);
  revalidatePath(`/payroll/runs/${payRunId}/payments`);
  revalidatePath(`/payroll/runs/${payRunId}/payments/${batchId}`);

  return {
    status: "success",
    message: `Generated ${result.data.fileName}. Download is available.`,
  };
}

export async function markPayRunAllocationReturned(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_returns.manage",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const allocationId = textValue(formData, "allocationId");
  const payRunId = textValue(formData, "payRunId");
  const batchId = textValue(formData, "batchId");
  const outcomeRaw = textValue(formData, "outcome");
  const outcome =
    outcomeRaw === "REJECTED" ? ("REJECTED" as const) : ("RETURNED" as const);
  const returnCode = textValue(formData, "returnCode");
  const returnReason = textValue(formData, "returnReason");

  if (!allocationId) {
    return { status: "error", message: "Something went wrong opening this payment. Refresh the page and try again." };
  }

  const audit = await getAuditRequestMetadata();
  const { markPaymentAllocationReturned } = await import(
    "@/src/modules/payroll/services/payment-returns"
  );
  const result = await markPaymentAllocationReturned({
    allocationId,
    actorUserId: actor.actor.userId,
    outcome,
    returnCode: returnCode || null,
    returnReason: returnReason || null,
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}`);
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
    if (batchId) {
      revalidatePath(`/payroll/runs/${payRunId}/payments/${batchId}`);
    }
  }

  return {
    status: "success",
    message: `Payment marked as ${humanizeEnum(result.status).toLowerCase()}.`,
  };
}

export async function resolvePayRunAllocation(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_returns.manage",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const allocationId = textValue(formData, "allocationId");
  const payRunId = textValue(formData, "payRunId");
  const batchId = textValue(formData, "batchId");
  const resolutionNote = textValue(formData, "resolutionNote");

  if (!allocationId) {
    return { status: "error", message: "Something went wrong opening this payment. Refresh the page and try again." };
  }

  const audit = await getAuditRequestMetadata();
  const { resolvePaymentAllocation } = await import(
    "@/src/modules/payroll/services/payment-returns"
  );
  const result = await resolvePaymentAllocation({
    allocationId,
    actorUserId: actor.actor.userId,
    resolutionNote,
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}`);
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
    if (batchId) {
      revalidatePath(`/payroll/runs/${payRunId}/payments/${batchId}`);
    }
  }

  return { status: "success", message: "Allocation marked resolved." };
}

export async function regeneratePayRunAllocation(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_returns.manage",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const allocationId = textValue(formData, "allocationId");
  const payRunId = textValue(formData, "payRunId");
  const batchId = textValue(formData, "batchId");
  const note = textValue(formData, "note");

  if (!allocationId) {
    return { status: "error", message: "Something went wrong opening this payment. Refresh the page and try again." };
  }

  const audit = await getAuditRequestMetadata();
  const { regenerateFailedPaymentAllocation } = await import(
    "@/src/modules/payroll/services/payment-returns"
  );
  const result = await regenerateFailedPaymentAllocation({
    allocationId,
    actorUserId: actor.actor.userId,
    note: note || null,
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}`);
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
    if (batchId) {
      revalidatePath(`/payroll/runs/${payRunId}/payments/${batchId}`);
    }
  }

  return {
    status: "success",
    message: "Replacement payment allocation created; original preserved.",
  };
}

export async function cancelPayRunPaymentBatch(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_batches.prepare",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const batchId = textValue(formData, "batchId");
  const payRunId = textValue(formData, "payRunId");
  const reason = textValue(formData, "reason") || null;

  if (!batchId) {
    return { status: "error", message: "Something went wrong opening this payment batch. Refresh the page and try again." };
  }

  const audit = await getAuditRequestMetadata();
  const result = await cancelAchPaymentBatch({
    batchId,
    actorUserId: actor.actor.userId,
    reason,
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}`);
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
    revalidatePath(`/payroll/runs/${payRunId}/payments/${batchId}`);
  }

  return { status: "success", message: "Batch cancelled." };
}

export async function releasePayRunPaymentBatch(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_batches.export",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const batchId = textValue(formData, "batchId");
  const payRunId = textValue(formData, "payRunId");

  if (!batchId) {
    return { status: "error", message: "Something went wrong opening this payment batch. Refresh the page and try again." };
  }

  const audit = await getAuditRequestMetadata();
  const result = await markAchPaymentBatchReleased({
    batchId,
    actorUserId: actor.actor.userId,
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}`);
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
    revalidatePath(`/payroll/runs/${payRunId}/payments/${batchId}`);
  }

  return { status: "success", message: "Batch marked sent to bank." };
}

export async function reconcilePayRunPaymentBatch(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor(
    "payroll.payment_batches.export",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const batchId = textValue(formData, "batchId");
  const payRunId = textValue(formData, "payRunId");

  if (!batchId) {
    return { status: "error", message: "Something went wrong opening this payment batch. Refresh the page and try again." };
  }

  const audit = await getAuditRequestMetadata();
  const result = await markAchPaymentBatchReconciled({
    batchId,
    actorUserId: actor.actor.userId,
    audit,
  });

  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}`);
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
    revalidatePath(`/payroll/runs/${payRunId}/payments/${batchId}`);
  }

  return { status: "success", message: "Batch reconciled." };
}

/** The run's payment batches, for the one-press Send and Match steps. */
async function runBatches(payRunId: string) {
  const organizationId = await getSessionOrganizationId();
  const run = organizationId
    ? await prisma.payRun.findFirst({
        where: { id: payRunId, organizationId },
        select: { status: true, achPaymentBatches: { select: { id: true, status: true, detailCount: true, bankExportProfile: { select: { adapterKind: true } } } } },
      })
    : null;
  return run
    ? { status: run.status, batches: run.achPaymentBatches.map((batch) => ({ id: batch.id, status: batch.status, detailCount: batch.detailCount, adapterKind: batch.bankExportProfile.adapterKind })) }
    : null;
}

const RUN_NOT_FOUND = "We couldn't find this pay run. It may have been deleted. Refresh the page.";
const BANK_FILE_OPEN = "A First Citizens file was made for this run and is not finished. Send it or cancel it first.";

/**
 * "I've paid everyone": payments entered on the bank's website by hand. Makes
 * the bank record for whatever is not in one yet and marks it sent: the same
 * two recorded steps as doing each by itself, with the same checks.
 */
export async function markPayRunPaidByHand(
  _prev: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const [prepare, send] = await Promise.all([
    requireActor("payroll.payment_batches.prepare", "payroll.manage"),
    requireActor("payroll.payment_batches.export", "payroll.manage"),
  ]);
  if (!prepare.ok) return { status: "error", message: prepare.message };
  if (!send.ok) return { status: "error", message: send.message };

  const payRunId = textValue(formData, "payRunId");
  const before = payRunId ? await runBatches(payRunId) : null;
  if (!before) return { status: "error", message: RUN_NOT_FOUND };
  if (unsentBankFile(before.batches)) return { status: "error", message: BANK_FILE_OPEN };

  const actorUserId = send.actor.userId;
  const audit = await getAuditRequestMetadata();
  const made = await createAchPaymentBatch({ payRunId, actorUserId, preferManualRegister: true, audit });
  const toSend = ((await runBatches(payRunId))?.batches ?? []).filter((batch) => isPaidByHand(batch.adapterKind) && !["RELEASED", "RECONCILED", "CANCELLED", "INVALIDATED"].includes(batch.status));
  // Everything may already be in a record somebody made earlier; that one is sent.
  const madeEarlier = !made.ok && toSend.length > 0 && (made.error === ALL_PAYMENTS_IN_A_BATCH || made.error === NO_BANK_PAYMENTS_READY);
  if (!made.ok && !madeEarlier) return { status: "error", message: made.error };

  let paid = 0;
  let problem: string | null = null;
  for (const batch of toSend) {
    const sent = await markAchPaymentBatchReleased({ batchId: batch.id, actorUserId, audit });
    if (sent.ok) paid += batch.detailCount;
    else problem ??= sent.error;
  }

  revalidatePath(`/payroll/runs/${payRunId}`, "layout");
  if (problem) return { status: "error", message: problem };
  return { status: "success", message: `${paid} ${paid === 1 ? "payment" : "payments"} marked as sent to the bank.` };
}

/** "They all match": every sent payment shows on the bank statement. */
export async function matchPayRunPayments(
  previous: PayrollPaymentActionState,
  formData: FormData,
): Promise<PayrollPaymentActionState> {
  const actor = await requireActor("payroll.manage");
  if (!actor.ok) return { status: "error", message: actor.message };

  const payRunId = textValue(formData, "payRunId");
  const run = payRunId ? await runBatches(payRunId) : null;
  if (!run) return { status: "error", message: RUN_NOT_FOUND };
  if (unsentBankFile(run.batches)) return { status: "error", message: BANK_FILE_OPEN };
  if (!run.batches.some((batch) => batch.status === "RELEASED" || batch.status === "RECONCILED")) {
    return { status: "error", message: "Mark the payments as sent first." };
  }

  const audit = await getAuditRequestMetadata();
  for (const batch of run.batches.filter((row) => row.status === "RELEASED")) {
    const matched = await markAchPaymentBatchReconciled({ batchId: batch.id, actorUserId: actor.actor.userId, audit });
    if (!matched.ok) return { status: "error", message: matched.error };
  }
  if (run.status === "POSTED") {
    const result = await reconcilePayRun(previous, formData);
    if (result.status === "error") return { status: "error", message: result.message };
  }
  revalidatePath(`/payroll/runs/${payRunId}`, "layout");
  return { status: "success", message: "Payments matched to the bank statement." };
}
