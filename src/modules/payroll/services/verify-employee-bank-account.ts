import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { accountsAfterRemoval } from "@/src/modules/payroll/lib/payroll-bank-change";
import {
  announcePayrollBankChanges,
  BankChangeRefused,
  NOBODY_TO_APPROVE,
  otherBankChangeApprovers,
  requestPayrollBankChange,
} from "@/src/modules/payroll/services/payroll-bank-change";
import { maskAccountNumber } from "@/src/modules/payroll/lib/payslip-preview";

export type VerifyBankAccountResult =
  | { ok: true; accountId: string; verificationStatus: string }
  | { ok: false; error: string };

/**
 * Mark an employee payment destination verified (maker-checker-friendly).
 * Never logs or returns the full account number.
 */
export async function verifyEmployeeBankAccount(input: {
  accountId: string;
  actorUserId: string;
  method?: string;
  audit?: AuditRequestMetadata;
}): Promise<VerifyBankAccountResult> {
  const account = await prisma.employeeBankAccount.findUnique({
    where: { id: input.accountId },
    select: {
      id: true,
      organizationId: true,
      employeeId: true,
      accountNumberLastFour: true,
      isActive: true,
      verificationStatus: true,
      isVerified: true,
    },
  });

  if (!account || !account.isActive) {
    return { ok: false, error: "This employee has no active bank account on file. Add one on their payroll profile first." };
  }

  const updated = await prisma.employeeBankAccount.update({
    where: { id: account.id },
    data: {
      isVerified: true,
      verificationStatus: "VERIFIED",
      verificationMethod: input.method ?? "MANUAL_REVIEW",
      verifiedAt: new Date(),
      verifiedByUserId: input.actorUserId,
    },
    select: { id: true, verificationStatus: true },
  });

  await recordAuditEvent(prisma, {
    userId: input.actorUserId,
    organizationId: account.organizationId,
    moduleKey: "payroll",
    action: "VERIFY_PAYMENT_INSTRUCTION",
    entityType: "EmployeeBankAccount",
    entityId: account.id,
    description: `Verified payment instruction ending in ${account.accountNumberLastFour}.`,
    oldValues: {
      verificationStatus: account.verificationStatus,
      isVerified: account.isVerified,
      accountNumberMasked: maskAccountNumber(`••••${account.accountNumberLastFour}`),
    },
    newValues: {
      verificationStatus: updated.verificationStatus,
      isVerified: true,
      accountNumberMasked: `••••${account.accountNumberLastFour}`,
    },
    ipAddress: input.audit?.ipAddress,
    userAgent: input.audit?.userAgent,
    clientHostName: input.audit?.clientHostName,
  });

  return {
    ok: true,
    accountId: updated.id,
    verificationStatus: updated.verificationStatus,
  };
}

/**
 * Take one account away: sent to another payroll person like any other bank
 * change. It stays in use until they approve.
 */
export async function requestBankAccountRemoval(input: {
  accountId: string;
  actorUserId: string;
  organizationId: string;
  audit?: AuditRequestMetadata;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const account = await prisma.employeeBankAccount.findFirst({
    where: { id: input.accountId, organizationId: input.organizationId },
    select: {
      isActive: true,
      employee: { select: { id: true, employeeNumber: true, firstName: true, lastName: true } },
    },
  });
  if (!account) {
    return { ok: false, error: "We couldn't find this bank account. It may have been deleted — refresh the page." };
  }
  if (!account.isActive) return { ok: false, error: "This account is already out of use. Refresh the page." };
  const { employee } = account;
  const onFile = await prisma.employeeBankAccount.findMany({
    where: { employeeId: employee.id, isActive: true },
    orderBy: { sortOrder: "asc" },
    include: { allocations: { where: { isActive: true }, take: 1, select: { fixedAmount: true, percentage: true } } },
  });
  const left = accountsAfterRemoval(onFile, input.accountId);
  if (!left.ok) return { ok: false, error: left.message };
  if (!(await otherBankChangeApprovers(input.organizationId, input.actorUserId, employee.id)).length) {
    return { ok: false, error: NOBODY_TO_APPROVE };
  }
  try {
    const request = await prisma.$transaction((tx) =>
      requestPayrollBankChange(tx, {
        organizationId: input.organizationId,
        employee,
        actorUserId: input.actorUserId,
        source: "REMOVE",
        note: "Remove an account",
        audit: input.audit,
        accounts: left.accounts.map((row) => ({
          financialInstitutionId: row.financialInstitutionId,
          bankName: row.bankName,
          branchName: row.branchName,
          branchCode: row.branchCode,
          routingNumber: row.routingNumber,
          accountNumber: row.accountNumber,
          lastFour: row.accountNumberLastFour,
          accountName: row.accountHolderName,
          accountType: row.accountType,
          settlementMethod: row.settlementMethod,
          amount: row.allocations[0]?.fixedAmount == null ? null : Number(row.allocations[0].fixedAmount),
          percentage: row.allocations[0]?.percentage == null ? null : Number(row.allocations[0].percentage),
          isPrimary: row.isPrimary,
          effectiveFrom: row.effectiveFrom,
          effectiveTo: row.effectiveTo,
        })),
      }),
    );
    await announcePayrollBankChanges({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      requests: [request],
    });
    return { ok: true };
  } catch (error) {
    if (error instanceof BankChangeRefused) return { ok: false, error: error.message };
    console.error("Unable to ask for a bank account to be removed:", error);
    return { ok: false, error: "The request couldn't be saved. Please try again." };
  }
}
