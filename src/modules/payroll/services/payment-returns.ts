/**
 * Payment returns / reconciliation — does NOT reverse the pay run or unrelated payments.
 */

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { resolveActorOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  BankAccountDecryptError,
  decryptAccountNumber,
  encryptAccountNumber,
  isEncryptedAccountNumber,
} from "@/src/modules/payroll/lib/bank-account-crypto";
import { filterEffectiveBankSetup } from "@/src/modules/payroll/lib/effective-dated-banking";
import { requiresVerifiedBankAccounts } from "@/src/modules/payroll/lib/payroll-banking-flags";
import { maskAccountNumber } from "@/src/modules/payroll/lib/payslip-preview";

function money(value: { toString(): string }): number {
  return Number(value.toString());
}

/** A payment by id, only in the organisation of the person acting. */
async function ownAllocation(input: { allocationId: string; actorUserId: string }) {
  const organizationId = await resolveActorOrganizationId({ actorUserId: input.actorUserId });
  return { id: input.allocationId, payrollPayment: { organizationId: organizationId ?? "" } };
}

export type MarkAllocationReturnedResult =
  | {
      ok: true;
      allocationId: string;
      status: "RETURNED" | "REJECTED";
    }
  | { ok: false; error: string };

export type ResolveAllocationResult =
  | { ok: true; allocationId: string }
  | { ok: false; error: string };

export type RegenerateFailedPaymentResult =
  | {
      ok: true;
      originalAllocationId: string;
      replacementAllocationId: string;
    }
  | { ok: false; error: string };

/**
 * Mark a payment allocation as RETURNED or REJECTED.
 * Preserves the original row; does not reverse the pay run or sibling payments.
 */
export async function markPaymentAllocationReturned(input: {
  allocationId: string;
  actorUserId: string;
  outcome: "RETURNED" | "REJECTED";
  returnCode?: string | null;
  returnReason?: string | null;
  returnedAmount?: number | null;
  settledAt?: Date | null;
  audit?: AuditRequestMetadata;
}): Promise<MarkAllocationReturnedResult> {
  const allocation = await prisma.payrollPaymentAllocation.findFirst({
    where: await ownAllocation(input),
    include: {
      payrollPayment: {
        select: {
          id: true,
          organizationId: true,
          payRunId: true,
          employeeId: true,
        },
      },
    },
  });

  if (!allocation) {
    return { ok: false, error: "We couldn't find this payment allocation. It may have been deleted — refresh the page." };
  }

  if (
    allocation.status === "RETURNED" ||
    allocation.status === "REJECTED" ||
    allocation.status === "RESOLVED" ||
    allocation.status === "CANCELLED"
  ) {
    return {
      ok: false,
      error: `Allocation is already ${allocation.status}.`,
    };
  }

  const lineAmount = money(allocation.amount);
  const returnedAmount =
    input.returnedAmount == null
      ? lineAmount
      : Math.min(lineAmount, Math.max(0, input.returnedAmount));

  const now = new Date();
  await prisma.payrollPaymentAllocation.update({
    where: { id: allocation.id },
    data: {
      status: input.outcome,
      returnCode: input.returnCode?.trim() || null,
      returnReason: input.returnReason?.trim() || null,
      returnedAmount: new Prisma.Decimal(returnedAmount.toFixed(2)),
      returnedAt: now,
      settledAt: input.settledAt ?? now,
    },
  });

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: allocation.payrollPayment.organizationId,
    moduleKey: "payroll",
    action: "PAYMENT_ALLOCATION_RETURN",
    entityType: "PayrollPaymentAllocation",
    entityId: allocation.id,
    description: `Marked payment allocation ${input.outcome} (${allocation.accountNumberMasked}, ${returnedAmount.toFixed(2)} ${allocation.currencyCode}).`,
    newValues: {
      outcome: input.outcome,
      returnCode: input.returnCode?.trim() || null,
      returnReason: input.returnReason?.trim() || null,
      returnedAmount,
      accountNumberMasked: allocation.accountNumberMasked,
      payRunId: allocation.payrollPayment.payRunId,
      payrollPaymentId: allocation.payrollPayment.id,
    },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  try {
    const { notifyPaymentAllocationReturned } = await import(
      "@/src/modules/payroll/services/notify-payroll-events"
    );
    await notifyPaymentAllocationReturned({
      allocationId: allocation.id,
      employeeId: allocation.payrollPayment.employeeId,
      payRunId: allocation.payrollPayment.payRunId,
      outcome: input.outcome,
      amount: returnedAmount,
      currencyCode: allocation.currencyCode,
      accountMasked: allocation.accountNumberMasked,
      returnReason: input.returnReason?.trim() || null,
    });
  } catch (notifyError) {
    console.error(
      "Unable to notify employee about returned payment allocation:",
      notifyError,
    );
  }

  return { ok: true, allocationId: allocation.id, status: input.outcome };
}

/**
 * Mark a returned/rejected/failed allocation as RESOLVED (manual payment / acknowledged).
 * Does not reverse the pay run. Original failed txn row is preserved.
 */
export async function resolvePaymentAllocation(input: {
  allocationId: string;
  actorUserId: string;
  resolutionNote: string;
  audit?: AuditRequestMetadata;
}): Promise<ResolveAllocationResult> {
  const note = input.resolutionNote.trim();
  if (!note) {
    return { ok: false, error: "A resolution note is required." };
  }

  const allocation = await prisma.payrollPaymentAllocation.findFirst({
    where: await ownAllocation(input),
    include: {
      payrollPayment: {
        select: { id: true, organizationId: true, payRunId: true },
      },
    },
  });

  if (!allocation) {
    return { ok: false, error: "We couldn't find this payment allocation. It may have been deleted — refresh the page." };
  }

  if (
    allocation.status !== "RETURNED" &&
    allocation.status !== "REJECTED" &&
    allocation.status !== "FAILED"
  ) {
    return {
      ok: false,
      error: `Only RETURNED, REJECTED, or FAILED allocations can be resolved (current: ${allocation.status}).`,
    };
  }

  const now = new Date();
  await prisma.payrollPaymentAllocation.update({
    where: { id: allocation.id },
    data: {
      status: "RESOLVED",
      resolutionNote: note,
      resolvedAt: now,
      resolvedByUserId: input.actorUserId,
      settledAt: allocation.settledAt ?? now,
    },
  });

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: allocation.payrollPayment.organizationId,
    moduleKey: "payroll",
    action: "PAYMENT_ALLOCATION_RESOLVE",
    entityType: "PayrollPaymentAllocation",
    entityId: allocation.id,
    description: `Resolved payment allocation ${allocation.accountNumberMasked} as manual/acknowledged.`,
    newValues: {
      resolutionNote: note,
      previousStatus: allocation.status,
      accountNumberMasked: allocation.accountNumberMasked,
      payRunId: allocation.payrollPayment.payRunId,
    },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return { ok: true, allocationId: allocation.id };
}

const ALREADY_REPLACED =
  "This payment was already dealt with, so it can't be paid again. Refresh the page to see how.";

type PaymentDestination = Pick<
  Prisma.PayrollPaymentAllocationUncheckedCreateInput,
  | "employeeBankAccountId"
  | "financialInstitutionId"
  | "beneficiaryName"
  | "bankName"
  | "branchCode"
  | "branchName"
  | "accountType"
  | "accountNumberMasked"
  | "accountNumberEncrypted"
>;

/**
 * Where a replacement goes: the same account as it is on file today, the one
 * that took its place, or the person's main account. Never the old number.
 */
async function currentAccountFor(original: {
  employeeBankAccountId: string | null;
  sourceAllocationId: string | null;
  payrollPayment: { organizationId: string; employeeId: string };
}): Promise<
  | { ok: true; destination: PaymentDestination; sourceAllocationId: string | null }
  | { ok: false; error: string }
> {
  const onFile = filterEffectiveBankSetup(
    await prisma.employeeBankAccount.findMany({
      where: {
        organizationId: original.payrollPayment.organizationId,
        employeeId: original.payrollPayment.employeeId,
        isActive: true,
        archivedAt: null,
      },
      include: { allocations: { where: { isActive: true } } },
      orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
    }),
    new Date(),
  );
  const oldId = original.employeeBankAccountId;
  const account =
    onFile.find((row) => oldId != null && row.id === oldId) ??
    onFile.find((row) => oldId != null && row.supersedesAccountId === oldId) ??
    onFile.find((row) => row.isPrimary) ??
    (onFile.length === 1 ? onFile[0] : undefined);
  if (!account) {
    return { ok: false, error: "They have no current bank account to pay. Add or choose their main account first." };
  }
  if (!account.isVerified && (await requiresVerifiedBankAccounts())) {
    return { ok: false, error: "Their current bank account has not been verified yet. Verify it first." };
  }
  const plain = isEncryptedAccountNumber(account.accountNumber)
    ? decryptAccountNumber(account.accountNumber)
    : account.accountNumber;
  if (!plain) return { ok: false, error: new BankAccountDecryptError().message };
  return {
    ok: true,
    sourceAllocationId: account.id === oldId ? original.sourceAllocationId : null,
    destination: {
      employeeBankAccountId: account.id,
      financialInstitutionId: account.financialInstitutionId,
      beneficiaryName: account.accountHolderName,
      bankName: account.bankName,
      branchCode: account.branchCode,
      branchName: account.branchName,
      accountType: account.accountType,
      accountNumberMasked: maskAccountNumber(plain),
      accountNumberEncrypted: encryptAccountNumber(plain),
    },
  };
}

/**
 * Create a replacement READY allocation for a failed/returned line.
 * Original row stays RETURNED/REJECTED/FAILED — never deleted.
 */
export async function regenerateFailedPaymentAllocation(input: {
  allocationId: string;
  actorUserId: string;
  note?: string | null;
  audit?: AuditRequestMetadata;
}): Promise<RegenerateFailedPaymentResult> {
  const original = await prisma.payrollPaymentAllocation.findFirst({
    where: await ownAllocation(input),
    include: {
      payrollPayment: {
        select: { id: true, organizationId: true, payRunId: true, employeeId: true },
      },
    },
  });

  if (!original) {
    return { ok: false, error: "We couldn't find this payment allocation. It may have been deleted — refresh the page." };
  }

  if (
    original.status !== "RETURNED" &&
    original.status !== "REJECTED" &&
    original.status !== "FAILED"
  ) {
    return {
      ok: false,
      error: `Only RETURNED, REJECTED, or FAILED allocations can be regenerated (current: ${original.status}).`,
    };
  }

  if (original.resolvedAt) {
    return { ok: false, error: ALREADY_REPLACED };
  }

  const account = await currentAccountFor(original);
  if (!account.ok) {
    return account;
  }

  // Only what came back is paid again (a return can be partial).
  const amount = original.returnedAmount ?? original.amount;
  if (money(amount) <= 0) {
    return { ok: false, error: "Nothing came back on this payment, so there is nothing to pay again." };
  }

  const replacement = await prisma.$transaction(async (tx) => {
    // Claim it first: a second click, or somebody else, finds it taken.
    const claimed = await tx.payrollPaymentAllocation.updateMany({
      where: {
        id: original.id,
        status: { in: ["RETURNED", "REJECTED", "FAILED"] },
        resolvedAt: null,
      },
      data: {
        resolutionNote:
          input.note?.trim() ||
          original.resolutionNote ||
          "Superseded by regenerated payment allocation.",
        resolvedAt: new Date(),
        resolvedByUserId: input.actorUserId,
      },
    });
    if (claimed.count === 0) return null;

    const maxSequence = await tx.payrollPaymentAllocation.aggregate({
      where: { payrollPaymentId: original.payrollPaymentId },
      _max: { sequence: true },
    });

    return tx.payrollPaymentAllocation.create({
      data: {
        payrollPaymentId: original.payrollPaymentId,
        sourceAllocationId: account.sourceAllocationId,
        ...account.destination,
        amount,
        currencyCode: original.currencyCode,
        sequence: (maxSequence._max.sequence ?? original.sequence) + 1,
        allocationKind: original.allocationKind,
        status: "READY",
      },
      select: { id: true },
    });
  });

  if (!replacement) {
    return { ok: false, error: ALREADY_REPLACED };
  }

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: original.payrollPayment.organizationId,
    moduleKey: "payroll",
    action: "PAYMENT_ALLOCATION_REGENERATE",
    entityType: "PayrollPaymentAllocation",
    entityId: replacement.id,
    description: `Regenerated payment allocation from ${original.accountNumberMasked} (original ${original.id} preserved).`,
    newValues: {
      originalAllocationId: original.id,
      replacementAllocationId: replacement.id,
      accountNumberMasked: original.accountNumberMasked,
      paidToAccountMasked: account.destination.accountNumberMasked,
      amount: money(amount),
      payRunId: original.payrollPayment.payRunId,
      note: input.note?.trim() || null,
    },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return {
    ok: true,
    originalAllocationId: original.id,
    replacementAllocationId: replacement.id,
  };
}
