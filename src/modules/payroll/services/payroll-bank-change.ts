import { NotificationSeverity, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { findUsersWithAnyPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import {
  encryptAccountNumber,
  isEncryptedAccountNumber,
  isMaskedAccountDisplay,
} from "@/src/modules/payroll/lib/bank-account-crypto";
import { accountNumberLastFour } from "@/src/modules/payroll/lib/employee-bank-account-adapter";
import {
  bankRowsToAllocationDrafts,
  validatePayrollAllocations,
} from "@/src/modules/payroll/lib/payroll-allocation-validation";
import {
  bankChangeIsStale,
  payrollBankChangeSummary,
  payrollShareLabel,
  type PayrollBankChange,
  type PayrollBankChangeAccount,
} from "@/src/modules/payroll/lib/payroll-bank-change";
import {
  isPayrollBankingFeatureEnabled,
  PAYROLL_BANKING_FEATURE_FLAGS,
} from "@/src/modules/payroll/lib/payroll-banking-flags";
import {
  deactivateEmployeeBankSetup,
  replaceEmployeeBankSetup,
  type BankAccountWriteInput,
} from "@/src/modules/payroll/services/replace-employee-bank-setup";

type Tx = Prisma.TransactionClient;

export const BANK_CHANGE_DECIDERS = ["payroll.bank_accounts.update", "payroll.manage"];

/** A change that can't be sent; the message is for the person entering it. */
export class BankChangeRefused extends Error {}

export const NOBODY_TO_APPROVE =
  "A second payroll person has to approve bank changes, and nobody else can yet. Ask an administrator to give another person the payroll role, then try again.";

const ALREADY_WAITING =
  "A bank change for this person is already waiting under Payroll → Bank changes. It has to be decided or withdrawn before another can be sent.";

/** Everyone else who could approve this person's bank change. */
export async function otherBankChangeApprovers(organizationId: string, actorUserId: string, employeeId: string): Promise<string[]> {
  const [users, own] = await Promise.all([
    findUsersWithAnyPermission(organizationId, BANK_CHANGE_DECIDERS),
    prisma.user.findMany({ where: { employeeId }, select: { id: true } }),
  ]);
  const excluded = new Set([actorUserId, ...own.map((user) => user.id)]);
  return users.filter((user) => !excluded.has(user.id)).map((user) => user.id);
}

/** One bank change per person at a time, and none applied while another is being entered. */
async function lockEmployee(tx: Tx, employeeId: string) {
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "hr"."employees" WHERE "id" = ${employeeId} FOR UPDATE`);
}

async function loadBankFlags() {
  const [splitDepositEnabled, fixedAmountEnabled, percentageEnabled, remainderEnabled, multipleAccountsEnabled] = await Promise.all([
    isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.SPLIT_DEPOSIT_ENABLED),
    isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.FIXED_AMOUNT_ALLOCATION_ENABLED),
    isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.PERCENTAGE_ALLOCATION_ENABLED),
    isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.REMAINDER_ALLOCATION_ENABLED),
    isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.MULTIPLE_EMPLOYEE_BANK_ACCOUNTS_ENABLED),
  ]);
  return { splitDepositEnabled, fixedAmountEnabled, percentageEnabled, remainderEnabled, multipleAccountsEnabled };
}

export type RequestedBankChange = { requestId: string; employeeId: string; employeeName: string; summary: string };

/** Store payroll's change for a second person to approve. Nothing on file changes. */
export async function requestPayrollBankChange(
  tx: Tx,
  input: {
    organizationId: string;
    employee: { id: string; employeeNumber: string; firstName: string; lastName: string };
    actorUserId: string;
    source: PayrollBankChange["source"];
    accounts: readonly BankAccountWriteInput[];
    paymentMethod?: PayrollBankChange["paymentMethod"];
    note?: string | null;
    audit?: AuditRequestMetadata;
  },
): Promise<RequestedBankChange> {
  const flags = await loadBankFlags();
  if (input.accounts.length > 1 && !flags.multipleAccountsEnabled) {
    throw new BankChangeRefused("Paying into more than one account is switched off.");
  }
  const validation = validatePayrollAllocations(bankRowsToAllocationDrafts([...input.accounts]), flags);
  if (!validation.ok) throw new BankChangeRefused(validation.error);

  await lockEmployee(tx, input.employee.id);
  const pending = await tx.employeeChangeRequest.count({
    where: { employeeId: input.employee.id, kind: "BANK", status: "PENDING" },
  });
  if (pending > 0) throw new BankChangeRefused(ALREADY_WAITING);

  const onFile = await tx.employeeBankAccount.findMany({
    where: { employeeId: input.employee.id, isActive: true },
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      bankName: true,
      accountNumber: true,
      accountNumberLastFour: true,
      isPrimary: true,
      allocations: { where: { isActive: true }, take: 1, select: { fixedAmount: true, percentage: true } },
    },
  });

  const accounts = input.accounts.map((account): PayrollBankChangeAccount => {
    let number = account.accountNumber;
    if (isMaskedAccountDisplay(number)) {
      const lastFour = number.replace(/\D/g, "").slice(-4);
      const saved = onFile.find((row) => row.accountNumberLastFour === lastFour);
      if (!saved) throw new BankChangeRefused("Type the full account number again. The saved one could not be kept.");
      number = saved.accountNumber;
    }
    const encrypted = isEncryptedAccountNumber(number) ? number : encryptAccountNumber(number);
    if (!encrypted) throw new BankChangeRefused("Enter the account number.");
    return {
      financialInstitutionId: account.financialInstitutionId,
      bankName: account.bankName,
      branchName: account.branchName,
      branchCode: account.branchCode ?? null,
      routingNumber: account.routingNumber ?? null,
      accountNumber: encrypted,
      accountNumberLastFour: account.lastFour ?? accountNumberLastFour(account.accountNumber),
      accountName: account.accountName,
      accountType: account.accountType ?? "SAVINGS",
      settlementMethod: account.settlementMethod ?? "ACH",
      amount: account.isPrimary ? null : account.amount,
      percentage: account.isPrimary ? null : account.percentage,
      isPrimary: account.isPrimary,
      effectiveFrom: account.effectiveFrom?.toISOString() ?? null,
      effectiveTo: account.effectiveTo?.toISOString() ?? null,
    };
  });

  const change: PayrollBankChange = {
    version: 4,
    source: input.source,
    accounts,
    basedOn: onFile.map((row) => row.id),
    paymentMethod: input.paymentMethod ?? null,
  };
  const summary = payrollBankChangeSummary(change);
  const created = await tx.employeeChangeRequest.create({
    data: {
      organizationId: input.organizationId,
      employeeId: input.employee.id,
      kind: "BANK",
      changes: change as unknown as Prisma.InputJsonValue,
      previousValues: onFile.map((row) => {
        const allocation = row.allocations[0];
        return {
          bankName: row.bankName,
          last4: row.accountNumberLastFour,
          share: payrollShareLabel({
            isPrimary: row.isPrimary,
            amount: allocation?.fixedAmount == null ? null : Number(allocation.fixedAmount),
            percentage: allocation?.percentage == null ? null : Number(allocation.percentage),
          }),
        };
      }),
      note: input.note ?? null,
      requestedByUserId: input.actorUserId,
      // A second person checks it, so there is no waiting period.
      availableFrom: null,
    },
    select: { id: true },
  });
  await recordAuditEvent(tx, {
    userId: input.actorUserId,
    organizationId: input.organizationId,
    moduleKey: "payroll",
    action: "CREATE",
    entityType: "EmployeeChangeRequest",
    entityId: created.id,
    description: `Asked for ${input.employee.employeeNumber} to be paid to ${summary}. Waiting for another payroll person.`,
    newValues: {
      source: input.source,
      accounts: accounts.map((row) => ({ bankName: row.bankName, last4: row.accountNumberLastFour, share: payrollShareLabel(row) })),
      paymentMethod: change.paymentMethod,
    },
    ...input.audit,
  });
  return {
    requestId: created.id,
    employeeId: input.employee.id,
    employeeName: `${input.employee.firstName} ${input.employee.lastName}`,
    summary,
  };
}

/** Always sent, whatever their notice settings: an unexpected one is how a wrong change is caught. */
export async function tellEmployeeAboutBankChange(input: { employeeId: string; requestId: string; title: string; message: string }) {
  try {
    const users = await prisma.user.findMany({
      where: { employeeId: input.employeeId, isActive: true },
      select: { id: true, email: true, firstName: true, lastName: true },
    });
    if (!users.length) return;
    await createSystemNotification({
      title: input.title,
      message: input.message,
      severity: NotificationSeverity.WARNING,
      moduleKey: "payroll",
      actionUrl: "/me",
      relatedType: "EmployeeChangeRequest",
      relatedId: input.requestId,
      recipients: users.map((user) => ({
        userId: user.id,
        email: user.email,
        name: `${user.firstName} ${user.lastName}`,
        sendEmail: true,
      })),
    });
  } catch (error) {
    console.error("[bank-change] employee notice failed:", error);
  }
}

/** After the change is stored: tell each employee, and the other payroll people once. */
export async function announcePayrollBankChanges(input: { organizationId: string; actorUserId: string; requests: readonly RequestedBankChange[] }) {
  if (!input.requests.length) return;
  for (const request of input.requests) {
    await tellEmployeeAboutBankChange({
      employeeId: request.employeeId,
      requestId: request.requestId,
      title: "Payroll asked to change your pay account",
      message: `Your pay would go to: ${request.summary}. Another payroll person has to approve it first. If this is wrong, withdraw it on My Profile and tell payroll straight away.`,
    });
  }
  const first = input.requests[0]!;
  const approvers = new Set<string>();
  for (const request of input.requests) {
    for (const id of await otherBankChangeApprovers(input.organizationId, input.actorUserId, request.employeeId)) approvers.add(id);
  }
  await notifyWithPreferences({
    type: "profile_changes",
    userIds: [...approvers],
    title: input.requests.length === 1 ? "Bank account change to approve" : `${input.requests.length} bank account changes to approve`,
    message:
      input.requests.length === 1
        ? `Payroll entered a change for ${first.employeeName}: ${first.summary}. Check it against their bank document, then approve or reject it.`
        : "Payroll brought these in from a file. Check each one against the person's bank document, then approve or reject it.",
    actionUrl: "/payroll/bank-changes",
    relatedType: "EmployeeChangeRequest",
    relatedId: first.requestId,
  }).catch((error) => console.error("[bank-change] approver notice failed:", error));
}

/** Apply an approved change. The caller has claimed the request and checked who is deciding. */
export async function applyPayrollBankChange(
  tx: Tx,
  input: {
    organizationId: string;
    employeeId: string;
    requestId: string;
    requestedByUserId: string;
    change: PayrollBankChange;
    now: Date;
  },
): Promise<void> {
  await lockEmployee(tx, input.employeeId);
  const onFile = await tx.employeeBankAccount.findMany({
    where: { employeeId: input.employeeId, isActive: true },
    select: { id: true },
  });
  if (bankChangeIsStale(input.change, onFile.map((row) => row.id))) {
    throw new Error("This person's accounts have changed since this was entered. Reject it and enter the change again.");
  }
  const reason = `Entered by payroll and approved by another payroll person (${input.requestId})`;
  if (input.change.accounts.length === 0) {
    await deactivateEmployeeBankSetup(tx, { employeeId: input.employeeId, changeReason: reason, asOf: input.now });
  } else {
    const written = await replaceEmployeeBankSetup(tx, {
      organizationId: input.organizationId,
      employeeId: input.employeeId,
      createdByUserId: input.requestedByUserId,
      changeReason: reason,
      dataSource: input.change.source === "IMPORT" ? "IMPORT" : "MANUAL",
      flags: await loadBankFlags(),
      accounts: input.change.accounts.map((account) => ({
        ...account,
        // Kept encrypted; the last four come from the request.
        effectiveFrom: account.effectiveFrom ? new Date(account.effectiveFrom) : input.now,
        effectiveTo: account.effectiveTo ? new Date(account.effectiveTo) : null,
        lastFour: account.accountNumberLastFour,
        verificationStatus: "VERIFIED" as const,
        isVerified: true,
      })),
    });
    if (written.error) throw new Error(written.error);
  }
  if (input.change.paymentMethod) {
    await tx.payrollProfile.updateMany({
      where: { employeeId: input.employeeId },
      data: { paymentMethod: input.change.paymentMethod },
    });
  }
}
