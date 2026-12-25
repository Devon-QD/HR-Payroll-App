"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireCapability } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import {
  commitPaymentInstructionImport,
  loadPaymentInstructionImportContext,
  previewPaymentInstructionsFromCsv,
} from "@/src/modules/payroll/services/import-payment-instructions";
import type { PaymentInstructionImportMode } from "@/src/modules/payroll/lib/payment-instruction-import";
import {
  requestBankAccountRemoval,
  verifyEmployeeBankAccount,
} from "@/src/modules/payroll/services/verify-employee-bank-account";
import {
  cancelAchPaymentBatch,
  markAchPaymentBatchReconciled,
  markAchPaymentBatchReleased,
} from "@/src/modules/payroll/services/ach-payment-batch";

export type PaymentInstructionImportActionState = {
  status: "idle" | "preview" | "success" | "error";
  message: string;
  /** Summary and issues only — never the parsed rows (account numbers). */
  previewJson?: string;
  /** The uploaded CSV, sent back on commit and validated again there. */
  csvText?: string;
  mode?: PaymentInstructionImportMode;
  summaryJson?: string;
};

async function actorOrganizationId(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { organizationId: true },
  });
  return user?.organizationId ?? null;
}

export async function previewPaymentInstructionImportAction(
  _prev: PaymentInstructionImportActionState,
  formData: FormData,
): Promise<PaymentInstructionImportActionState> {
  const capabilities = await requireCapability(
    "payroll.payment_instructions.import",
  );
  const mode = (String(formData.get("mode") ?? "CREATE_ONLY") ===
  "UPDATE_EXPLICIT"
    ? "UPDATE_EXPLICIT"
    : "CREATE_ONLY") as PaymentInstructionImportMode;
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return { status: "error", message: "Choose a CSV file to import." };
  }
  const csvText = await file.text();
  const orgId = await actorOrganizationId(capabilities.userId);
  if (!orgId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const context = await loadPaymentInstructionImportContext(orgId);
  const result = previewPaymentInstructionsFromCsv({
    csvText,
    mode,
    knownEmployeeNumbers: context.knownEmployeeNumbers,
    existingActiveKeys: context.existingActiveKeys,
  });
  if (!result.ok) {
    return { status: "error", message: result.error };
  }

  return {
    status: "preview",
    message: result.preview.ok
      ? `Preview OK — ${result.preview.summary.validRows} valid row(s). Confirm to commit.`
      : `Preview has ${result.preview.summary.errorRows} blocking error(s).`,
    previewJson: JSON.stringify({
      ok: result.preview.ok,
      summary: result.preview.summary,
      issues: result.preview.issues,
    }),
    csvText,
    mode,
  };
}

export async function commitPaymentInstructionImportAction(
  _prev: PaymentInstructionImportActionState,
  formData: FormData,
): Promise<PaymentInstructionImportActionState> {
  const capabilities = await requireCapability(
    "payroll.payment_instructions.import",
  );
  const orgId = await actorOrganizationId(capabilities.userId);
  if (!orgId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const csvText = String(formData.get("csvText") ?? "");
  const mode = (String(formData.get("mode") ?? "CREATE_ONLY") ===
  "UPDATE_EXPLICIT"
    ? "UPDATE_EXPLICIT"
    : "CREATE_ONLY") as PaymentInstructionImportMode;
  if (String(formData.get("confirm") ?? "") !== "1") {
    return {
      status: "error",
      message: "Confirmation required before saving imported instructions.",
    };
  }
  if (!csvText.trim()) {
    return { status: "error", message: "Run preview before committing." };
  }

  // Step-up: importing bank destinations changes where pay goes.
  const stepUp = await requireRecentMfa();
  if (!stepUp.ok) {
    return { status: "error", message: stepUp.message };
  }

  const audit = await getAuditRequestMetadata();
  // The service parses and validates the CSV again: nothing from the
  // preview step is trusted.
  const summary = await commitPaymentInstructionImport({
    organizationId: orgId,
    actorUserId: capabilities.userId,
    mode,
    csvText,
    audit,
  });

  revalidatePath("/payroll");
  revalidatePath("/payroll/payment-instructions/import");
  revalidatePath("/payroll/bank-changes");

  if (summary.failed > 0 && summary.created + summary.updated === 0) {
    return {
      status: "error",
      message: summary.errors.join(" ") || "Import failed.",
      summaryJson: JSON.stringify(summary),
    };
  }

  return {
    status: "success",
    message: `Sent for approval: ${summary.created} new and ${summary.updated} changed. Skipped ${summary.skipped}, failed ${summary.failed}. Another payroll person approves them under Bank changes.`,
    summaryJson: JSON.stringify(summary),
  };
}

export async function verifyPaymentInstructionAction(formData: FormData) {
  const capabilities = await requireCapability("payroll.bank_accounts.verify");
  const accountId = String(formData.get("accountId") ?? "");
  const employeeId = String(formData.get("employeeId") ?? "");
  const audit = await getAuditRequestMetadata();
  const result = await verifyEmployeeBankAccount({
    accountId,
    actorUserId: capabilities.userId,
    audit,
  });
  if (!result.ok) {
    return { status: "error" as const, message: result.error };
  }
  revalidatePath("/payroll");
  if (employeeId) {
    revalidatePath(`/payroll/employees/${employeeId}`);
  }
  return { status: "success" as const, message: "Payment instruction verified." };
}

export async function deactivatePaymentInstructionAction(formData: FormData) {
  const capabilities = await requireCapability("payroll.bank_accounts.disable");
  const accountId = String(formData.get("accountId") ?? "");
  const employeeId = String(formData.get("employeeId") ?? "");
  // Step-up: removing a pay destination is a bank-detail change.
  const stepUp = await requireRecentMfa();
  if (!stepUp.ok) {
    return { status: "error" as const, message: stepUp.message };
  }
  const audit = await getAuditRequestMetadata();
  const result = await requestBankAccountRemoval({
    accountId,
    actorUserId: capabilities.userId,
    organizationId: (await actorOrganizationId(capabilities.userId)) ?? "",
    audit,
  });
  if (!result.ok) {
    return { status: "error" as const, message: result.error };
  }
  revalidatePath("/payroll/bank-changes");
  revalidatePath("/payroll");
  if (employeeId) {
    revalidatePath(`/payroll/employees/${employeeId}`);
  }
  return {
    status: "success" as const,
    message: "Sent for approval. The account stays in use until another payroll person approves removing it.",
  };
}

export type PaymentInstructionLifecycleState = {
  status: "idle" | "error" | "success";
  message: string;
};

export async function verifyPaymentInstruction(
  _prev: PaymentInstructionLifecycleState,
  formData: FormData,
): Promise<PaymentInstructionLifecycleState> {
  return verifyPaymentInstructionAction(formData);
}

export async function deactivatePaymentInstruction(
  _prev: PaymentInstructionLifecycleState,
  formData: FormData,
): Promise<PaymentInstructionLifecycleState> {
  return deactivatePaymentInstructionAction(formData);
}

export async function cancelPaymentBatchAction(formData: FormData) {
  const capabilities = await requireCapability(
    "payroll.payment_batches.prepare",
  );
  const batchId = String(formData.get("batchId") ?? "");
  const reason = String(formData.get("reason") ?? "") || null;
  const payRunId = String(formData.get("payRunId") ?? "");
  const audit = await getAuditRequestMetadata();
  const result = await cancelAchPaymentBatch({
    batchId,
    actorUserId: capabilities.userId,
    reason,
    audit,
  });
  if (!result.ok) {
    return { status: "error" as const, message: result.error };
  }
  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
  }
  return { status: "success" as const, message: "Batch cancelled." };
}

export async function releasePaymentBatchAction(formData: FormData) {
  const capabilities = await requireCapability("payroll.payment_batches.export");
  const batchId = String(formData.get("batchId") ?? "");
  const payRunId = String(formData.get("payRunId") ?? "");
  const audit = await getAuditRequestMetadata();
  const result = await markAchPaymentBatchReleased({
    batchId,
    actorUserId: capabilities.userId,
    audit,
  });
  if (!result.ok) {
    return { status: "error" as const, message: result.error };
  }
  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
  }
  return { status: "success" as const, message: "Batch marked released." };
}

export async function reconcilePaymentBatchAction(formData: FormData) {
  const capabilities = await requireCapability("payroll.payment_batches.export");
  const batchId = String(formData.get("batchId") ?? "");
  const payRunId = String(formData.get("payRunId") ?? "");
  const audit = await getAuditRequestMetadata();
  const result = await markAchPaymentBatchReconciled({
    batchId,
    actorUserId: capabilities.userId,
    audit,
  });
  if (!result.ok) {
    return { status: "error" as const, message: result.error };
  }
  if (payRunId) {
    revalidatePath(`/payroll/runs/${payRunId}/payments`);
  }
  return { status: "success" as const, message: "Batch reconciled." };
}
