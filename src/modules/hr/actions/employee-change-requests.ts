"use server";

import path from "node:path";
import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  employeeStorageFolderLabel,
  resolveStoredFileAbsolutePath,
  safeStoredFileName,
  storeUploadedFile,
} from "@/src/lib/stored-file";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { syncEmployeeUserLoginEmail } from "@/src/modules/auth/services/provision-employee-user";
import { addWorkingDays } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import { loadHolidaySet } from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { findUsersWithAnyPermission } from "@/src/modules/hr/data/find-users-with-permission";
import {
  approvalWaitBlocker,
  BANK_DOCUMENT_MAX_BYTES,
  BANK_DOCUMENT_MIME_TYPES,
  BANK_WAIT_WORKING_DAYS,
  bankRequestAccounts,
  bankShareLabel,
  MAX_BANK_REQUEST_ACCOUNTS,
  validateBankSplit,
  type BankRequestAccount,
  type BankRequestChanges,
  type BankRequestValues,
  buildPersonalChanges,
  CONTACT_FIELDS,
  decisionBlocker,
  FIELD_LABELS,
  IDENTITY_FIELDS,
  PERSONAL_FIELDS,
  type PersonalChanges,
  type PersonalField,
  validateBankAccountNumber,
  validateContactDetails,
} from "@/src/modules/hr/lib/employee-change-request";
import { redactIdentityForAudit } from "@/src/modules/hr/lib/redact-identity";
import { decryptAccountNumber, encryptAccountNumber } from "@/src/modules/payroll/lib/bank-account-crypto";
import {
  isPayrollBankingFeatureEnabled,
  PAYROLL_BANKING_FEATURE_FLAGS,
} from "@/src/modules/payroll/lib/payroll-banking-flags";
import {
  getTtFinancialInstitutionById,
  OTHER_FINANCIAL_INSTITUTION_ID,
} from "@/src/modules/payroll/lib/tt-financial-institutions";
import { replaceEmployeeBankSetup } from "@/src/modules/payroll/services/replace-employee-bank-setup";

export type ChangeRequestFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors?: Record<string, string>;
};

const PERSONAL_DECIDE = "people.manage";
const BANK_DECIDE = ["payroll.bank_accounts.update", "payroll.manage"];
/** Supporting documents for change requests live under uploads/change-requests/. */
const CHANGE_REQUEST_FILE_PREFIX = "change-requests";
const ACCOUNT_TYPES = ["SAVINGS", "CHEQUING", "CURRENT", "CREDIT_UNION_SHARES", "OTHER"] as const;

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function revalidateAll(employeeId: string) {
  revalidatePath("/me");
  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath("/people/change-requests");
  revalidatePath("/payroll/bank-changes");
}

/** The signed-in employee's own record, or an error. */
async function ownEmployee() {
  const session = await requireActor("people.profile.view_own");
  if (!session.ok) return { ok: false as const, message: session.message };
  const actor = session.actor;
  if (!actor.employeeId) return { ok: false as const, message: "No employee record is linked to your account." };
  const employee = await prisma.employee.findUnique({ where: { id: actor.employeeId } });
  if (!employee || employee.isArchived) return { ok: false as const, message: "Your employee record could not be found." };
  if (employee.fileFrozenAt) {
    return { ok: false as const, message: "Your record is closed for changes while you leave the organisation. Contact HR." };
  }
  return { ok: true as const, actor, employee };
}

function isoDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function personalSnapshot(employee: {
  [K in Exclude<PersonalField, "dateOfBirth">]: string | null;
} & { dateOfBirth: Date | null }): Record<PersonalField, string | null> {
  return {
    firstName: employee.firstName,
    middleName: employee.middleName,
    lastName: employee.lastName,
    preferredName: employee.preferredName,
    dateOfBirth: isoDate(employee.dateOfBirth),
    personalEmail: employee.personalEmail,
    address: employee.address,
    nisNumber: employee.nisNumber,
    birNumber: employee.birNumber,
    idType: employee.idType,
    idNumber: employee.idNumber,
  };
}

function redactChangesForAudit(changes: PersonalChanges) {
  return Object.fromEntries(
    Object.entries(changes).map(([field, change]) => [
      field,
      IDENTITY_FIELDS.has(field as PersonalField)
        ? { from: redactIdentityForAudit(change?.from ?? null), to: redactIdentityForAudit(change?.to ?? null) }
        : change,
    ]),
  );
}

async function notifyDeciders(input: {
  organizationId: string;
  permissions: string[];
  exceptUserIds: string[];
  exceptEmployeeId: string;
  title: string;
  message: string;
  actionUrl: string;
  requestId: string;
}) {
  const [users, subjectUsers] = await Promise.all([
    findUsersWithAnyPermission(input.organizationId, input.permissions),
    prisma.user.findMany({ where: { employeeId: input.exceptEmployeeId }, select: { id: true } }),
  ]);
  const excluded = new Set([...input.exceptUserIds, ...subjectUsers.map((user) => user.id)]);
  const userIds = users.filter((user) => !excluded.has(user.id)).map((user) => user.id);
  await notifyWithPreferences({
    type: "profile_changes",
    userIds,
    title: input.title,
    message: input.message,
    actionUrl: input.actionUrl,
    relatedType: "EmployeeChangeRequest",
    relatedId: input.requestId,
  }).catch((error) => console.error("[change-requests] notify failed:", error));
}

/** Phone and emergency contact: saved straight away, audited. */
export async function updateMyContactDetails(
  _previous: ChangeRequestFormState,
  formData: FormData,
): Promise<ChangeRequestFormState> {
  const own = await ownEmployee();
  if (!own.ok) return { status: "error", message: own.message };
  const { actor, employee } = own;

  const result = validateContactDetails(
    Object.fromEntries(CONTACT_FIELDS.map((field) => [field, text(formData, field)])),
  );
  if (!result.ok) return { status: "error", message: "Check the highlighted fields.", fieldErrors: result.fieldErrors };

  const before = Object.fromEntries(CONTACT_FIELDS.map((field) => [field, employee[field]]));
  const changed = CONTACT_FIELDS.filter((field) => (employee[field] ?? null) !== result.values[field]);
  if (changed.length === 0) return { status: "success", message: "Nothing to change." };

  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.employee.update({ where: { id: employee.id }, data: result.values });
    await recordAuditEvent(tx, {
      userId: actor.userId,
      organizationId: employee.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "Employee",
      entityId: employee.id,
      description: `Employee ${employee.employeeNumber} updated their own contact details (${changed.map((field) => FIELD_LABELS[field]).join(", ")}).`,
      oldValues: before,
      newValues: result.values,
      ...metadata,
    });
  });
  revalidateAll(employee.id);
  return { status: "success", message: "Contact details saved." };
}

/** Name, date of birth, address, personal email, identity: HR approves. */
export async function submitPersonalChangeRequest(
  _previous: ChangeRequestFormState,
  formData: FormData,
): Promise<ChangeRequestFormState> {
  const own = await ownEmployee();
  if (!own.ok) return { status: "error", message: own.message };
  const { actor, employee } = own;

  const pending = await prisma.employeeChangeRequest.count({
    where: { employeeId: employee.id, kind: "PERSONAL", status: "PENDING" },
  });
  if (pending > 0) {
    return { status: "error", message: "You already have a personal details change waiting for HR. Withdraw it first to send a different one." };
  }

  const current = personalSnapshot(employee);
  // Identity numbers are shown masked, so a new number arrives as `<field>New`;
  // a blank one means "leave it as it is".
  const proposed: Partial<Record<PersonalField, string>> = {};
  for (const field of PERSONAL_FIELDS) {
    if (IDENTITY_FIELDS.has(field)) {
      const next = text(formData, `${field}New`).trim();
      if (next) proposed[field] = next;
    } else if (formData.has(field)) {
      proposed[field] = text(formData, field);
    }
  }
  const built = buildPersonalChanges(current, proposed, todayIsoDate());
  if (!built.ok) return { status: "error", message: built.message, fieldErrors: built.fieldErrors };

  const note = text(formData, "note").trim().slice(0, 1000) || null;
  const metadata = await getAuditRequestMetadata(formData);
  const request = await prisma.$transaction(async (tx) => {
    const created = await tx.employeeChangeRequest.create({
      data: {
        organizationId: employee.organizationId,
        employeeId: employee.id,
        kind: "PERSONAL",
        changes: built.changes as Prisma.InputJsonValue,
        note,
        requestedByUserId: actor.userId,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.userId,
      organizationId: employee.organizationId,
      moduleKey: "hr",
      action: "CREATE",
      entityType: "EmployeeChangeRequest",
      entityId: created.id,
      description: `Employee ${employee.employeeNumber} asked to change: ${Object.keys(built.changes).map((field) => FIELD_LABELS[field as PersonalField]).join(", ")}.`,
      newValues: redactChangesForAudit(built.changes),
      ...metadata,
    });
    return created;
  });

  await notifyDeciders({
    organizationId: employee.organizationId,
    permissions: [PERSONAL_DECIDE],
    exceptUserIds: [actor.userId],
    exceptEmployeeId: employee.id,
    title: "Personal details change to review",
    message: `${employee.firstName} ${employee.lastName} asked to change their ${Object.keys(built.changes).map((field) => FIELD_LABELS[field as PersonalField].toLowerCase()).join(", ")}.`,
    actionUrl: "/people/change-requests",
    requestId: request.id,
  });
  revalidateAll(employee.id);
  return { status: "success", message: "Sent to HR. You'll get a notice when it's decided." };
}

/** New pay destination: payroll approves after the wait. */
export async function submitBankChangeRequest(
  _previous: ChangeRequestFormState,
  formData: FormData,
): Promise<ChangeRequestFormState> {
  const own = await ownEmployee();
  if (!own.ok) return { status: "error", message: own.message };
  const { actor, employee } = own;

  const pending = await prisma.employeeChangeRequest.count({
    where: { employeeId: employee.id, kind: "BANK", status: "PENDING" },
  });
  if (pending > 0) {
    return { status: "error", message: "You already have a bank change waiting for payroll. Withdraw it first to send a different one." };
  }

  // Several accounts: the main one gets the rest of the pay, each other a fixed amount.
  const count = Math.min(Math.max(Number(text(formData, "accountCount")) || 1, 1), MAX_BANK_REQUEST_ACCOUNTS);
  const fieldErrors: Record<string, string> = {};
  const accounts: BankRequestAccount[] = [];
  for (let index = 0; index < count; index++) {
    const f = (name: string) => text(formData, `a${index}_${name}`).trim();
    const key = (name: string) => `a${index}_${name}`;
    const institutionId = f("financialInstitutionId");
    const institution = getTtFinancialInstitutionById(institutionId);
    const otherName = f("otherBankName");
    if (!institution && institutionId !== OTHER_FINANCIAL_INSTITUTION_ID) fieldErrors[key("financialInstitutionId")] = "Choose the bank.";
    if (institutionId === OTHER_FINANCIAL_INSTITUTION_ID && !otherName) fieldErrors[key("otherBankName")] = "Enter the bank's name.";
    const holder = f("accountHolderName");
    if (!holder) fieldErrors[key("accountHolderName")] = "Enter the name on the account.";
    const accountType = f("accountType");
    if (!(ACCOUNT_TYPES as readonly string[]).includes(accountType)) fieldErrors[key("accountType")] = "Choose the account type.";
    const number = validateBankAccountNumber(f("accountNumber"), f("accountNumberConfirm"));
    if (!number.ok) fieldErrors[key("accountNumber")] = number.message;
    const isPrimary = index === 0;
    const amountText = f("fixedAmount").replace(/,/g, "");
    const fixedAmount = isPrimary ? null : amountText ? Number(amountText) : NaN;
    if (!isPrimary && (!Number.isFinite(fixedAmount) || (fixedAmount ?? 0) <= 0)) fieldErrors[key("fixedAmount")] = "Enter the amount for this account each pay.";
    if (!number.ok || fieldErrors[key("financialInstitutionId")] || fieldErrors[key("otherBankName")]) continue;
    const encrypted = encryptAccountNumber(number.value);
    if (!encrypted) return { status: "error", message: "The account number could not be stored securely. Contact payroll." };
    accounts.push({
      financialInstitutionId: institution?.id ?? OTHER_FINANCIAL_INSTITUTION_ID,
      bankName: institution?.name ?? otherName,
      routingNumber: institution?.routingCode ?? null,
      branchName: f("branchName") || null,
      accountHolderName: holder,
      accountType: accountType as BankRequestValues["accountType"],
      accountNumber: encrypted,
      accountNumberLastFour: number.value.slice(-4),
      isPrimary,
      fixedAmount: isPrimary ? null : fixedAmount,
    });
  }
  const document = formData.get("document");
  const documentFile = document instanceof File && document.size > 0 ? document : null;
  if (!documentFile) fieldErrors.document = "Attach a document from your bank showing the account (a bank letter or void cheque).";
  if (Object.keys(fieldErrors).length) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors };
  }
  const splitProblem = validateBankSplit(accounts);
  if (splitProblem) return { status: "error", message: splitProblem };
  if (accounts.length > 1) {
    const [multiple, split, fixed] = await Promise.all([
      isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.MULTIPLE_EMPLOYEE_BANK_ACCOUNTS_ENABLED),
      isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.SPLIT_DEPOSIT_ENABLED),
      isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.FIXED_AMOUNT_ALLOCATION_ENABLED),
    ]);
    if (!multiple || !split || !fixed) return { status: "error", message: "Paying into more than one account is switched off. Ask payroll." };
  }
  let stored: Awaited<ReturnType<typeof storeUploadedFile>>;
  try {
    stored = await storeUploadedFile({
      storageKey: path.posix.join(
        CHANGE_REQUEST_FILE_PREFIX,
        employeeStorageFolderLabel(employee),
        `${Date.now()}-${safeStoredFileName(documentFile!.name || "bank-document")}`,
      ),
      file: documentFile!,
      resolveAbsolutePath: (key) => resolveStoredFileAbsolutePath(key, CHANGE_REQUEST_FILE_PREFIX),
      maxBytes: BANK_DOCUMENT_MAX_BYTES,
      allowedMimeTypes: BANK_DOCUMENT_MIME_TYPES,
    });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "The document could not be saved.", fieldErrors: { document: "Use a PDF or photo up to 10 MB." } };
  }
  const values = accounts[0]!;
  const summary = accounts.map((a) => `${a.bankName} ••••${a.accountNumberLastFour} (${bankShareLabel(a)})`).join(", ");
  const changes: BankRequestChanges = { version: 2, accounts };

  const current = await prisma.employeeBankAccount.findMany({
    where: { employeeId: employee.id, isActive: true },
    select: { bankName: true, accountNumberLastFour: true, isPrimary: true },
    orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
  });

  const now = new Date();
  const holidays = await loadHolidaySet(employee.organizationId, now);
  const availableFrom = addWorkingDays(now, BANK_WAIT_WORKING_DAYS, holidays);
  const note = text(formData, "note").trim().slice(0, 1000) || null;
  const metadata = await getAuditRequestMetadata(formData);

  const request = await prisma.$transaction(async (tx) => {
    const created = await tx.employeeChangeRequest.create({
      data: {
        organizationId: employee.organizationId,
        employeeId: employee.id,
        kind: "BANK",
        changes: changes as unknown as Prisma.InputJsonValue,
        documentStorageKey: stored.storageKey,
        documentFileName: stored.fileName,
        documentMimeType: stored.mimeType,
        documentSize: stored.fileSize,
        previousValues: current.map((row) => ({ bankName: row.bankName, last4: row.accountNumberLastFour })),
        note,
        requestedByUserId: actor.userId,
        availableFrom,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.userId,
      organizationId: employee.organizationId,
      moduleKey: "payroll",
      action: "CREATE",
      entityType: "EmployeeChangeRequest",
      entityId: created.id,
      description: `Employee ${employee.employeeNumber} asked to change their pay accounts: ${summary}.`,
      newValues: {
        accounts: accounts.map((a) => ({ bankName: a.bankName, last4: a.accountNumberLastFour, share: bankShareLabel(a) })),
        availableFrom: availableFrom.toISOString(),
        document: stored.fileName,
      },
      ...metadata,
    });
    return created;
  });

  // Alert the employee too: an unexpected notice is how a stolen session shows up.
  await notifyWithPreferences({
    type: "profile_changes",
    userIds: [actor.userId],
    title: "Bank account change requested",
    message: `A change of your pay account${accounts.length > 1 ? "s" : ""} to ${summary} was requested. If this wasn't you, withdraw it on My Profile and tell HR straight away.`,
    actionUrl: "/me",
    relatedType: "EmployeeChangeRequest",
    relatedId: request.id,
    severity: "WARNING",
    email: {
      subject: "Your pay account change request",
      textBody: `A change of your pay account to ${values.bankName} ending ${values.accountNumberLastFour} was requested. If this wasn't you, withdraw it on My Profile and tell HR straight away.`,
      bodyHtml: `<p>A change of your pay account to <b>${values.bankName}</b> ending <b>${values.accountNumberLastFour}</b> was requested.</p><p>If this wasn't you, withdraw it on My Profile and tell HR straight away.</p>`,
      actionLabel: "Open My Profile",
    },
  }).catch((error) => console.error("[change-requests] notify employee failed:", error));
  await notifyDeciders({
    organizationId: employee.organizationId,
    permissions: BANK_DECIDE,
    exceptUserIds: [actor.userId],
    exceptEmployeeId: employee.id,
    title: "Bank account change to review",
    message: `${employee.firstName} ${employee.lastName} asked to be paid to ${summary}. It can be approved from ${availableFrom.toLocaleDateString("en-TT", { timeZone: "America/Port_of_Spain", day: "numeric", month: "short" })}.`,
    actionUrl: "/payroll/bank-changes",
    requestId: request.id,
  });
  revalidateAll(employee.id);
  return {
    status: "success",
    message: `Sent to payroll. For your security it can be approved after ${BANK_WAIT_WORKING_DAYS} working days; you'll keep being paid to your current account until then.`,
  };
}

export async function withdrawChangeRequest(
  _previous: ChangeRequestFormState,
  formData: FormData,
): Promise<ChangeRequestFormState> {
  const own = await ownEmployee();
  if (!own.ok) return { status: "error", message: own.message };
  const { actor, employee } = own;
  const id = text(formData, "requestId");
  const metadata = await getAuditRequestMetadata(formData);
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.employeeChangeRequest.updateMany({
      where: { id, employeeId: employee.id, status: "PENDING" },
      data: { status: "WITHDRAWN", decidedByUserId: actor.userId, decidedAt: new Date() },
    });
    if (result.count === 1) {
      await recordAuditEvent(tx, {
        userId: actor.userId,
        organizationId: employee.organizationId,
        moduleKey: "hr",
        action: "WITHDRAW",
        entityType: "EmployeeChangeRequest",
        entityId: id,
        description: `Employee ${employee.employeeNumber} withdrew a change request.`,
        ...metadata,
      });
    }
    return result.count;
  });
  if (updated !== 1) return { status: "error", message: "This request can no longer be withdrawn." };
  revalidateAll(employee.id);
  return { status: "success", message: "Request withdrawn." };
}

/** HR (personal) or payroll (bank) approves or rejects. */
export async function decideChangeRequest(
  _previous: ChangeRequestFormState,
  formData: FormData,
): Promise<ChangeRequestFormState> {
  const session = await requireActor();
  if (!session.ok) return { status: "error", message: session.message };
  const actor = session.actor;
  const id = text(formData, "requestId");
  const decision = text(formData, "decision");
  if (decision !== "APPROVE" && decision !== "REJECT") return { status: "error", message: "Choose approve or reject." };
  const decisionNote = text(formData, "decisionNote").trim().slice(0, 1000) || null;
  if (decision === "REJECT" && !decisionNote) {
    return { status: "error", message: "Say why it's rejected, so the employee knows what to do.", fieldErrors: { decisionNote: "Give a reason." } };
  }

  const request = await prisma.employeeChangeRequest.findUnique({ where: { id } });
  if (!request) return { status: "error", message: "This request could not be found." };
  const now = new Date();
  const blocker = decisionBlocker(
    request,
    {
      userId: actor.userId,
      employeeId: actor.employeeId ?? null,
      canDecidePersonal: actor.can(PERSONAL_DECIDE),
      canDecideBank: actor.canAny(...BANK_DECIDE),
    },
    now,
  );
  if (blocker) return { status: "error", message: blocker };
  if (decision === "APPROVE") {
    const wait = approvalWaitBlocker(request, now);
    if (wait) return { status: "error", message: wait };
  }
  if (request.kind === "BANK" && decision === "APPROVE") {
    const mfa = await requireRecentMfa({ next: "/payroll/bank-changes" });
    if (!mfa.ok) return { status: "error", message: mfa.message };
  }

  const employee = await prisma.employee.findUnique({ where: { id: request.employeeId } });
  if (!employee || employee.organizationId !== request.organizationId) {
    return { status: "error", message: "The employee record could not be found." };
  }
  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.employeeChangeRequest.updateMany({
        where: { id: request.id, status: "PENDING" },
        data: {
          status: decision === "APPROVE" ? "APPROVED" : "REJECTED",
          decidedByUserId: actor.userId,
          decidedAt: now,
          decisionNote,
          previousValues:
            request.kind === "PERSONAL" && decision === "APPROVE"
              ? (redactChangesForAudit(request.changes as PersonalChanges) as Prisma.InputJsonValue)
              : (request.previousValues ?? undefined),
        },
      });
      if (claimed.count !== 1) throw new Error("This request has already been decided.");

      if (decision === "APPROVE" && request.kind === "PERSONAL") {
        const changes = request.changes as PersonalChanges;
        const data: Record<string, unknown> = {};
        for (const [field, change] of Object.entries(changes)) {
          const to = change?.to ?? null;
          data[field] = field === "dateOfBirth" ? (to ? new Date(`${to}T00:00:00.000Z`) : null) : to;
        }
        await tx.employee.update({ where: { id: employee.id }, data });
        if ("personalEmail" in changes) {
          const user = await tx.user.findFirst({ where: { employeeId: employee.id }, select: { id: true } });
          if (user) await syncEmployeeUserLoginEmail(user.id, employee.id, tx);
        }
        await recordAuditEvent(tx, {
          userId: actor.userId,
          organizationId: employee.organizationId,
          moduleKey: "hr",
          action: "UPDATE",
          entityType: "Employee",
          entityId: employee.id,
          description: `Approved ${employee.employeeNumber}'s change request: ${Object.keys(changes).map((field) => FIELD_LABELS[field as PersonalField]).join(", ")}.`,
          newValues: redactChangesForAudit(changes),
          ...metadata,
        });
      }

      if (decision === "APPROVE" && request.kind === "BANK") {
        // The request lists the whole new setup (one or several accounts); it replaces the current one.
        const requested = bankRequestAccounts(request.changes);
        if (!requested.length) throw new Error("This request has no account to apply. Ask the employee to send it again.");
        const splitProblem = validateBankSplit(requested);
        if (splitProblem) throw new Error(splitProblem);
        const plainNumbers = requested.map((account) => decryptAccountNumber(account.accountNumber));
        if (plainNumbers.some((value) => !value)) throw new Error("A requested account number could not be read. Ask the employee to send it again.");
        const [split, fixed, percentage, remainder, multiple] = await Promise.all([
          isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.SPLIT_DEPOSIT_ENABLED),
          isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.FIXED_AMOUNT_ALLOCATION_ENABLED),
          isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.PERCENTAGE_ALLOCATION_ENABLED),
          isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.REMAINDER_ALLOCATION_ENABLED),
          isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.MULTIPLE_EMPLOYEE_BANK_ACCOUNTS_ENABLED),
        ]);
        const written = await replaceEmployeeBankSetup(tx, {
          organizationId: employee.organizationId,
          employeeId: employee.id,
          createdByUserId: actor.userId,
          changeReason: `Employee request approved by payroll (${request.id})`,
          accounts: requested.map((account, index) => ({
            financialInstitutionId: account.financialInstitutionId === OTHER_FINANCIAL_INSTITUTION_ID ? null : account.financialInstitutionId,
            bankName: account.bankName,
            branchName: account.branchName,
            routingNumber: account.routingNumber,
            accountNumber: plainNumbers[index]!,
            accountName: account.accountHolderName,
            accountType: account.accountType,
            settlementMethod: "ACH" as const,
            amount: account.isPrimary ? null : account.fixedAmount,
            percentage: null,
            isPrimary: account.isPrimary,
            effectiveFrom: now,
            changeReason: "Employee self-service request",
            verificationStatus: "VERIFIED" as const,
            isVerified: true,
          })),
          flags: {
            splitDepositEnabled: split,
            fixedAmountEnabled: fixed,
            percentageEnabled: percentage,
            remainderEnabled: remainder,
            multipleAccountsEnabled: multiple,
          },
        });
        if (written.error) throw new Error(written.error);
        await recordAuditEvent(tx, {
          userId: actor.userId,
          organizationId: employee.organizationId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "EmployeeBankAccount",
          entityId: employee.id,
          description: `Approved ${employee.employeeNumber}'s bank change: paid to ${requested.map((a) => `${a.bankName} ••••${a.accountNumberLastFour} (${bankShareLabel(a)})`).join(", ")} from now on.`,
          newValues: {
            accounts: requested.map((a) => ({ bankName: a.bankName, last4: a.accountNumberLastFour, share: bankShareLabel(a) })),
            requestId: request.id,
          },
          ...metadata,
        });
      }

      if (decision === "REJECT") {
        await recordAuditEvent(tx, {
          userId: actor.userId,
          organizationId: employee.organizationId,
          moduleKey: request.kind === "BANK" ? "payroll" : "hr",
          action: "REJECT",
          entityType: "EmployeeChangeRequest",
          entityId: request.id,
          description: `Rejected ${employee.employeeNumber}'s ${request.kind === "BANK" ? "bank" : "personal details"} change request.`,
          newValues: { decisionNote },
          ...metadata,
        });
      }
    });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "The decision could not be saved." };
  }

  const requester = await prisma.user.findFirst({ where: { employeeId: employee.id }, select: { id: true } });
  if (requester) {
    const what = request.kind === "BANK" ? "bank account change" : "personal details change";
    await notifyWithPreferences({
      type: "profile_changes",
      userIds: [requester.id],
      title: decision === "APPROVE" ? `Your ${what} was approved` : `Your ${what} was not approved`,
      message: decision === "APPROVE" ? "Your record has been updated." : (decisionNote ?? "See My Profile for details."),
      actionUrl: "/me",
      relatedType: "EmployeeChangeRequest",
      relatedId: request.id,
    }).catch((error) => console.error("[change-requests] notify requester failed:", error));
  }
  revalidateAll(employee.id);
  return { status: "success", message: decision === "APPROVE" ? "Approved and applied." : "Rejected; the employee has been told why." };
}
