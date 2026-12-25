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
import { APP_TIME_ZONE, todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { syncEmployeeUserLoginEmail } from "@/src/modules/auth/services/provision-employee-user";
import { addWorkingDays } from "@/src/modules/communication/helpdesk/lib/help-desk-rules";
import { loadHolidaySet } from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { findUsersWithAnyPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { loadCurrentPayAccounts } from "@/src/modules/hr/data/get-employee-change-requests";
import {
  approvalWaitBlocker,
  BANK_DOCUMENT_MAX_BYTES,
  BANK_DOCUMENT_MIME_TYPES,
  BANK_WAIT_WORKING_DAYS,
  bankRequestAccounts,
  bankShareLabel,
  validateBankSplit,
  isBankChangeRequest,
  planBankChange,
  type BankChangeMode,
  type BankChangeRequest,
  type BankRequestAccount,
  type BankRequestValues,
  buildPersonalChanges,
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
import {
  describeEmergencyContacts,
  emergencyContactRowsFromForm,
  resolveEmergencyContacts,
  sameEmergencyContacts,
  validateEmergencyContacts,
} from "@/src/modules/hr/lib/emergency-contacts";
import {
  EMERGENCY_CONTACTS_SELECT,
  replaceEmergencyContacts,
} from "@/src/modules/hr/services/emergency-contacts";
import { decryptAccountNumber, encryptAccountNumber } from "@/src/modules/payroll/lib/bank-account-crypto";
import {
  isPayrollBankingFeatureEnabled,
  PAYROLL_BANKING_FEATURE_FLAGS,
} from "@/src/modules/payroll/lib/payroll-banking-flags";
import { isPayrollBankChange, payrollBankChangeSummary, payrollShareLabel } from "@/src/modules/payroll/lib/payroll-bank-change";
import { applyPayrollBankChange, tellEmployeeAboutBankChange } from "@/src/modules/payroll/services/payroll-bank-change";
import { OTHER_FINANCIAL_INSTITUTION_ID } from "@/src/modules/payroll/lib/tt-financial-institutions";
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
  if (!employee || employee.isArchived) return { ok: false as const, message: "Your sign-in isn't linked to an employee record yet. Ask HR to link it for you." };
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

  const phoneResult = validateContactDetails({ phone: text(formData, "phone") });
  const contactsResult = validateEmergencyContacts(emergencyContactRowsFromForm(formData));
  if (!phoneResult.ok || !contactsResult.ok) {
    return {
      status: "error",
      message: contactsResult.ok ? "Check the highlighted fields." : contactsResult.message,
      fieldErrors: {
        ...(phoneResult.ok ? {} : phoneResult.fieldErrors),
        ...(contactsResult.ok ? {} : contactsResult.fieldErrors),
      },
    };
  }
  const phone = phoneResult.values.phone;
  const contacts = contactsResult.contacts;

  const savedContacts = await prisma.employeeEmergencyContact.findMany({
    where: { employeeId: employee.id },
    ...EMERGENCY_CONTACTS_SELECT,
  });
  const currentContacts = resolveEmergencyContacts({ ...employee, contacts: savedContacts });
  const phoneChanged = (employee.phone ?? null) !== phone;
  const contactsChanged = !sameEmergencyContacts(currentContacts, contacts);
  if (!phoneChanged && !contactsChanged) return { status: "success", message: "Nothing to change." };

  const changedLabels = [phoneChanged ? FIELD_LABELS.phone : null, contactsChanged ? "Emergency contacts" : null].filter(
    Boolean,
  );
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    if (phoneChanged) await tx.employee.update({ where: { id: employee.id }, data: { phone } });
    if (contactsChanged) await replaceEmergencyContacts(tx, employee.id, contacts);
    await recordAuditEvent(tx, {
      userId: actor.userId,
      organizationId: employee.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "Employee",
      entityId: employee.id,
      description: `Employee ${employee.employeeNumber} updated their own contact details (${changedLabels.join(", ")}).`,
      oldValues: { phone: employee.phone, emergencyContacts: describeEmergencyContacts(currentContacts) },
      newValues: { phone, emergencyContacts: describeEmergencyContacts(contacts) },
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

  // Two clear actions: change one of your accounts, or add another one.
  const mode: BankChangeMode = text(formData, "mode") === "ADD" ? "ADD" : "REPLACE";
  const current = await loadCurrentPayAccounts(employee.id);
  const targetId = text(formData, "targetAccountId");
  const target = mode === "REPLACE" ? (current.find((a) => a.id === targetId) ?? (current.length ? null : null)) : null;
  const fieldErrors: Record<string, string> = {};
  if (mode === "REPLACE" && current.length > 0 && !target) fieldErrors.targetAccountId = "Choose the account you want to change.";
  const f = (name: string) => text(formData, `a0_${name}`).trim();
  // Only banks with a routing code can be paid by bank transfer.
  const institution = await prisma.financialInstitution.findFirst({
    where: { id: f("financialInstitutionId"), isActive: true, archivedAt: null, isSelectableForEmployees: true, routingCode: { not: null } },
    select: { id: true, displayName: true, routingCode: true },
  });
  if (!institution?.routingCode) fieldErrors.a0_financialInstitutionId = "Choose the bank.";
  const holder = f("accountHolderName");
  if (!holder) fieldErrors.a0_accountHolderName = "Enter the name on the account.";
  const accountType = f("accountType");
  if (!(ACCOUNT_TYPES as readonly string[]).includes(accountType)) fieldErrors.a0_accountType = "Choose the account type.";
  const number = validateBankAccountNumber(f("accountNumber"), f("accountNumberConfirm"));
  if (!number.ok) fieldErrors.a0_accountNumber = number.message;
  // Amount: required to add an account; optional when changing an extra account (keeps its amount).
  const amountText = f("fixedAmount").replace(/,/g, "");
  const fixedAmount = amountText ? Number(amountText) : null;
  const needsAmount = mode === "ADD" && current.length > 0;
  if ((needsAmount && fixedAmount === null) || (fixedAmount !== null && (!Number.isFinite(fixedAmount) || fixedAmount <= 0 || Math.round(fixedAmount * 100) !== fixedAmount * 100))) {
    fieldErrors.a0_fixedAmount = "Enter the amount each pay (for example 250.00).";
  }
  const document = formData.get("document");
  const documentFile = document instanceof File && document.size > 0 ? document : null;
  if (!documentFile) fieldErrors.document = "Attach a document from your bank showing the account (a bank letter or void cheque).";
  if (Object.keys(fieldErrors).length || !number.ok || !institution) {
    return { status: "error", message: "Check the highlighted fields.", fieldErrors };
  }
  const plan = planBankChange(current, { mode, target, account: { fixedAmount: target?.isPrimary ? null : fixedAmount } });
  if (!plan.ok) return { status: "error", message: plan.message };
  if (plan.accounts.length > 1) {
    const [multiple, split, fixed] = await Promise.all([
      isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.MULTIPLE_EMPLOYEE_BANK_ACCOUNTS_ENABLED),
      isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.SPLIT_DEPOSIT_ENABLED),
      isPayrollBankingFeatureEnabled(PAYROLL_BANKING_FEATURE_FLAGS.FIXED_AMOUNT_ALLOCATION_ENABLED),
    ]);
    if (!multiple || !split || !fixed) return { status: "error", message: "Paying into more than one account is switched off. Ask payroll." };
  }
  const encrypted = encryptAccountNumber(number.value);
  if (!encrypted) return { status: "error", message: "The account number could not be stored securely. Contact payroll." };
  const newAccount: BankRequestAccount = {
    financialInstitutionId: institution.id,
    bankName: institution.displayName,
    routingNumber: institution.routingCode,
    branchName: f("branchName") || null,
    accountHolderName: holder,
    accountType: accountType as BankRequestValues["accountType"],
    accountNumber: encrypted,
    accountNumberLastFour: number.value.slice(-4),
    isPrimary: mode === "REPLACE" ? (target?.isPrimary ?? true) : current.length === 0,
    fixedAmount: mode === "REPLACE" ? (target?.isPrimary ? null : (fixedAmount ?? target?.fixedAmount ?? null)) : current.length === 0 ? null : fixedAmount,
  };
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
  const values = newAccount;
  const share = bankShareLabel(newAccount);
  const summary =
    mode === "ADD"
      ? `add ${newAccount.bankName} ••••${newAccount.accountNumberLastFour} (${share})`
      : `${target ? `replace ${target.bankName} ••••${target.last4} with` : "use"} ${newAccount.bankName} ••••${newAccount.accountNumberLastFour} (${share})`;
  const changes: BankChangeRequest = { version: 3, mode, target, account: newAccount };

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
        previousValues: current.map((row) => ({ bankName: row.bankName, last4: row.last4, share: bankShareLabel(row) })),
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
      description: `Employee ${employee.employeeNumber} asked to ${summary}.`,
      newValues: {
        mode,
        account: { bankName: values.bankName, last4: values.accountNumberLastFour, share },
        replaces: target ? { bankName: target.bankName, last4: target.last4 } : null,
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
    message: `A request to ${summary} was sent. If this wasn't you, withdraw it on My Profile and tell HR straight away.`,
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
    message: `${employee.firstName} ${employee.lastName} asked to ${summary}. It can be approved from ${availableFrom.toLocaleDateString("en-TT", { timeZone: APP_TIME_ZONE, day: "numeric", month: "short" })}.`,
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
  const request = await prisma.employeeChangeRequest.findUnique({ where: { id }, select: { requestedByUserId: true } });
  if (request && request.requestedByUserId !== actor.userId) {
    // Payroll entered it: tell them the employee stopped it.
    await notifyWithPreferences({
      type: "profile_changes",
      userIds: [request.requestedByUserId],
      title: "Bank change stopped by the employee",
      message: `${employee.firstName} ${employee.lastName} withdrew the bank change you entered. Check with them before sending another.`,
      actionUrl: "/payroll/bank-changes",
      relatedType: "EmployeeChangeRequest",
      relatedId: id,
    }).catch((error) => console.error("[change-requests] notify payroll failed:", error));
    revalidatePath(`/payroll/employees/${employee.id}`);
  }
  revalidateAll(employee.id);
  return { status: "success", message: "Request withdrawn." };
}

/** Payroll takes back a bank change they entered, before anyone decides it. */
export async function withdrawEnteredBankChange(
  _previous: ChangeRequestFormState,
  formData: FormData,
): Promise<ChangeRequestFormState> {
  const session = await requireActor("payroll.setup", "payroll.manage", "payroll.bank_accounts.update", "payroll.payment_instructions.import");
  if (!session.ok) return { status: "error", message: session.message };
  const actor = session.actor;
  const request = await prisma.employeeChangeRequest.findUnique({ where: { id: text(formData, "requestId") } });
  if (!request || request.kind !== "BANK" || request.requestedByUserId !== actor.userId || !isPayrollBankChange(request.changes)) {
    return { status: "error", message: "Only the person who entered this change can withdraw it." };
  }
  const metadata = await getAuditRequestMetadata(formData);
  const withdrawn = await prisma.$transaction(async (tx) => {
    const result = await tx.employeeChangeRequest.updateMany({
      where: { id: request.id, status: "PENDING" },
      data: { status: "WITHDRAWN", decidedByUserId: actor.userId, decidedAt: new Date() },
    });
    if (result.count !== 1) return false;
    await recordAuditEvent(tx, {
      userId: actor.userId,
      organizationId: request.organizationId,
      moduleKey: "payroll",
      action: "WITHDRAW",
      entityType: "EmployeeChangeRequest",
      entityId: request.id,
      description: "Withdrew a bank change entered by payroll.",
      ...metadata,
    });
    return true;
  });
  if (!withdrawn) return { status: "error", message: "This change has already been decided." };
  await tellEmployeeAboutBankChange({
    employeeId: request.employeeId,
    requestId: request.id,
    title: "Your pay account stays the same",
    message: "Payroll withdrew the change they had entered to your pay account.",
  });
  revalidateAll(request.employeeId);
  revalidatePath(`/payroll/employees/${request.employeeId}`);
  return { status: "success", message: "Change withdrawn." };
}

/** Institution ids for bank accounts: an id as-is, a catalogue key looked up, "other" as none. */
async function resolveInstitutionIds(tx: Prisma.TransactionClient, values: string[]): Promise<(string | null)[]> {
  const wanted = values.filter((v) => v && v !== OTHER_FINANCIAL_INSTITUTION_ID);
  if (!wanted.length) return values.map(() => null);
  const rows = await tx.financialInstitution.findMany({
    where: { OR: [{ id: { in: wanted } }, { catalogKey: { in: wanted } }] },
    select: { id: true, catalogKey: true },
  });
  return values.map((v) => rows.find((r) => r.id === v || r.catalogKey === v)?.id ?? null);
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
  if (!request) return { status: "error", message: "We couldn't find this request. It may have been deleted — refresh the page." };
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
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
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

      if (decision === "APPROVE" && request.kind === "BANK" && isPayrollBankChange(request.changes)) {
        const change = request.changes;
        await applyPayrollBankChange(tx, {
          organizationId: employee.organizationId,
          employeeId: employee.id,
          requestId: request.id,
          requestedByUserId: request.requestedByUserId,
          change,
          now,
        });
        await recordAuditEvent(tx, {
          userId: actor.userId,
          organizationId: employee.organizationId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "EmployeeBankAccount",
          entityId: employee.id,
          description: `Approved payroll's bank change for ${employee.employeeNumber}: paid to ${payrollBankChangeSummary(change)} from now on.`,
          newValues: {
            accounts: change.accounts.map((a) => ({ bankName: a.bankName, last4: a.accountNumberLastFour, share: payrollShareLabel(a) })),
            requestId: request.id,
            enteredByUserId: request.requestedByUserId,
          },
          ...metadata,
        });
      } else if (decision === "APPROVE" && request.kind === "BANK") {
        // Build the full new setup. Change-or-add requests (v3) apply to the
        // accounts on file now; older requests list the whole setup.
        type SetupRow = BankRequestAccount & { plainNumber: string };
        let requested: SetupRow[];
        if (isBankChangeRequest(request.changes)) {
          const change = request.changes;
          const onFile = await tx.employeeBankAccount.findMany({
            where: { employeeId: employee.id, isActive: true },
            orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
            include: { allocations: { where: { isActive: true }, select: { fixedAmount: true, receivesRemainder: true }, take: 1 } },
          });
          const current = onFile.map((row) => {
            const allocation = row.allocations[0];
            const isPrimary = row.isPrimary || Boolean(allocation?.receivesRemainder);
            return { id: row.id, bankName: row.bankName, last4: row.accountNumberLastFour, isPrimary, fixedAmount: isPrimary || allocation?.fixedAmount == null ? null : Number(allocation.fixedAmount) };
          });
          const plan = planBankChange(current, { mode: change.mode, target: change.target, account: { fixedAmount: change.account.fixedAmount } });
          if (!plan.ok) throw new Error(plan.message);
          requested = plan.accounts.map((planned) => {
            if (planned.source === "new") {
              const plain = decryptAccountNumber(change.account.accountNumber);
              if (!plain) throw new Error("The requested account number could not be read. Ask the employee to send it again.");
              return { ...change.account, isPrimary: planned.isPrimary, fixedAmount: planned.fixedAmount, plainNumber: plain };
            }
            const row = onFile.find((r) => r.id === planned.id)!;
            const plain = decryptAccountNumber(row.accountNumber);
            if (!plain) throw new Error(`The saved account ${row.bankName} ••••${row.accountNumberLastFour} could not be read. Update it on the payroll profile.`);
            return {
              financialInstitutionId: row.financialInstitutionId ?? OTHER_FINANCIAL_INSTITUTION_ID,
              bankName: row.bankName,
              routingNumber: row.routingNumber,
              branchName: row.branchName,
              accountHolderName: row.accountHolderName ?? "",
              accountType: row.accountType as BankRequestValues["accountType"],
              accountNumber: row.accountNumber,
              accountNumberLastFour: row.accountNumberLastFour,
              isPrimary: planned.isPrimary,
              fixedAmount: planned.fixedAmount,
              plainNumber: plain,
            };
          });
        } else {
          requested = bankRequestAccounts(request.changes).map((account) => {
            const plain = decryptAccountNumber(account.accountNumber);
            if (!plain) throw new Error("A requested account number could not be read. Ask the employee to send it again.");
            return { ...account, plainNumber: plain };
          });
        }
        if (!requested.length) throw new Error("This request has no account to apply. Ask the employee to send it again.");
        const splitProblem = validateBankSplit(requested);
        if (splitProblem) throw new Error(splitProblem);
        // Older requests carry the bank's catalogue key ("fcb"); accounts link by the institution's id.
        const institutionIds = await resolveInstitutionIds(
          tx,
          requested.map((a) => a.financialInstitutionId),
        );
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
            financialInstitutionId: institutionIds[index] ?? null,
            bankName: account.bankName,
            branchName: account.branchName,
            routingNumber: account.routingNumber,
            accountNumber: account.plainNumber,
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

  if (request.kind === "BANK" && isPayrollBankChange(request.changes)) {
    const summary = payrollBankChangeSummary(request.changes);
    await tellEmployeeAboutBankChange({
      employeeId: employee.id,
      requestId: request.id,
      title: decision === "APPROVE" ? "Your pay account was changed" : "Your pay account was not changed",
      message:
        decision === "APPROVE"
          ? `Payroll's change was approved. Your pay goes to: ${summary}. If this is wrong, tell payroll straight away.`
          : `The change payroll entered was not approved, so your pay account stays as it was. ${decisionNote ?? ""}`.trim(),
    });
    await notifyWithPreferences({
      type: "profile_changes",
      userIds: [request.requestedByUserId],
      title: decision === "APPROVE" ? "Bank change approved" : "Bank change not approved",
      message: `${employee.firstName} ${employee.lastName}: ${summary}.${decisionNote ? ` ${decisionNote}` : ""}`,
      actionUrl: "/payroll/bank-changes",
      relatedType: "EmployeeChangeRequest",
      relatedId: request.id,
    }).catch((error) => console.error("[change-requests] notify payroll failed:", error));
    revalidateAll(employee.id);
    revalidatePath(`/payroll/employees/${employee.id}`);
    return { status: "success", message: decision === "APPROVE" ? "Approved and applied. The employee has been told." : "Rejected. The employee and the person who entered it have been told." };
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
