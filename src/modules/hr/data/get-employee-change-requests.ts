import { userNames } from "@/src/lib/user-names";
import { decidedAction, didSteps, type DidStep } from "@/src/lib/who-did-what";
import "server-only";

import { prisma } from "@/lib/prisma";
import {
  resolveEmergencyContacts,
  type EmergencyContact,
} from "@/src/modules/hr/lib/emergency-contacts";
import { EMERGENCY_CONTACTS_SELECT } from "@/src/modules/hr/services/emergency-contacts";
import {
  bankRequestAccounts,
  bankShareLabel,
  isBankChangeRequest,
  type CurrentPayAccount,
  FIELD_LABELS,
  ID_TYPE_LABELS,
  type IdType,
  maskForDisplay,
  type PersonalChanges,
  type PersonalField,
} from "@/src/modules/hr/lib/employee-change-request";

import { isPayrollBankChange, payrollAccountLabel } from "@/src/modules/payroll/lib/payroll-bank-change";

export type ChangeLine = { label: string; from: string | null; to: string | null };

export type ChangeRequestRow = {
  id: string;
  kind: "PERSONAL" | "BANK";
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  createdAt: string;
  availableFrom: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  note: string | null;
  lines: ChangeLine[];
  /** Supporting document's file name (opened via /change-requests/<id>/document). */
  documentName: string | null;
  employee: { id: string; name: string; number: string };
  requestedByUserId: string;
  /** Bank change typed in by payroll, for another payroll person to approve. */
  enteredByPayroll: boolean;
  people: DidStep[];
};

function displayValue(field: PersonalField, value: string | null, reveal: boolean): string | null {
  if (field === "idType" && value) return ID_TYPE_LABELS[value as IdType] ?? value;
  return reveal ? value : maskForDisplay(field, value);
}

function linesFor(
  kind: "PERSONAL" | "BANK",
  changes: unknown,
  previousValues: unknown,
  reveal: boolean,
): ChangeLine[] {
  if (kind === "PERSONAL") {
    return Object.entries((changes ?? {}) as PersonalChanges).map(([field, change]) => ({
      label: FIELD_LABELS[field as PersonalField] ?? field,
      from: displayValue(field as PersonalField, change?.from ?? null, reveal),
      to: displayValue(field as PersonalField, change?.to ?? null, reveal),
    }));
  }
  if (isPayrollBankChange(changes)) {
    const before = Array.isArray(previousValues)
      ? (previousValues as Array<{ bankName?: string; last4?: string; share?: string }>)
          .map((row) => `${row.bankName ?? "Bank"} ••••${row.last4 ?? "????"}${row.share ? ` (${row.share})` : ""}`)
          .join(", ")
      : "";
    const method = changes.paymentMethod && changes.paymentMethod !== "BANK_TRANSFER" ? changes.paymentMethod.toLowerCase() : null;
    if (!changes.accounts.length) {
      return [{ label: "Pay account", from: before || null, to: method ? `none, paid by ${method}` : "none" }];
    }
    return [
      ...(before ? [{ label: "Now paid to", from: null, to: before }] : [{ label: "Now paid to", from: null, to: "no account on file" }]),
      ...changes.accounts.flatMap((account, index) => {
        const which = changes.accounts.length > 1 ? ` ${index + 1}` : "";
        return [
          { label: `New account${which}`, from: null, to: payrollAccountLabel(account) },
          ...(account.accountName ? [{ label: `Name on account${which}`, from: null, to: account.accountName }] : []),
          { label: `Account type${which}`, from: null, to: account.accountType.replaceAll("_", " ").toLowerCase() },
        ];
      }),
    ];
  }
  if (isBankChangeRequest(changes)) {
    const account = changes.account;
    const share = changes.mode === "ADD" ? bankShareLabel({ isPrimary: false, fixedAmount: account.fixedAmount }) : changes.target ? bankShareLabel({ isPrimary: changes.target.isPrimary, fixedAmount: account.fixedAmount ?? changes.target.fixedAmount }) : "rest of pay";
    return [
      changes.mode === "ADD"
        ? { label: "Add an account", from: null, to: `${account.bankName} ••••${account.accountNumberLastFour} (${share})` }
        : {
            label: "Change an account",
            from: changes.target ? `${changes.target.bankName} ••••${changes.target.last4}` : null,
            to: `${account.bankName} ••••${account.accountNumberLastFour} (${share})`,
          },
      { label: "Name on account", from: null, to: account.accountHolderName },
      { label: "Account type", from: null, to: account.accountType.replaceAll("_", " ").toLowerCase() },
      ...(account.branchName ? [{ label: "Branch", from: null, to: account.branchName }] : []),
    ];
  }
  const accounts = bankRequestAccounts(changes);
  const before = Array.isArray(previousValues)
    ? (previousValues as Array<{ bankName?: string; last4?: string }>)
        .map((row) => `${row.bankName ?? "Bank"} ••••${row.last4 ?? "????"}`)
        .join(", ") || null
    : null;
  return accounts.flatMap((account, index) => [
    {
      label: account.isPrimary ? "Main pay account" : `Also pay into`,
      from: index === 0 ? before : null,
      to: `${account.bankName} ••••${account.accountNumberLastFour} (${bankShareLabel(account)})`,
    },
    { label: index === 0 ? "Name on account" : `Name on account ${index + 1}`, from: null, to: account.accountHolderName },
    { label: index === 0 ? "Account type" : `Account type ${index + 1}`, from: null, to: account.accountType.replaceAll("_", " ").toLowerCase() },
    ...(account.branchName ? [{ label: index === 0 ? "Branch" : `Branch ${index + 1}`, from: null, to: account.branchName }] : []),
  ]);
}

type RequestRecord = Awaited<ReturnType<typeof prisma.employeeChangeRequest.findMany>>[number];

async function toRows(requests: RequestRecord[], reveal: boolean): Promise<ChangeRequestRow[]> {
  // board-allowed: names for the requests listed; Board members are payees and may ask for bank changes
  const employees = await prisma.employee.findMany({
    where: { id: { in: [...new Set(requests.map((row) => row.employeeId))] } },
    select: { id: true, firstName: true, lastName: true, preferredName: true, employeeNumber: true },
  });
  const byId = new Map(employees.map((row) => [row.id, row]));
  const names = await userNames(requests.flatMap((row) => [row.requestedByUserId, row.decidedByUserId]));
  return requests.map((row) => {
    const employee = byId.get(row.employeeId);
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      availableFrom: row.availableFrom?.toISOString() ?? null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      decisionNote: row.decisionNote,
      note: row.note,
      lines: linesFor(row.kind, row.changes, row.previousValues, reveal),
      documentName: row.documentFileName,
      employee: {
        id: row.employeeId,
        name: employee ? `${employee.preferredName || employee.firstName} ${employee.lastName}` : "Employee",
        number: employee?.employeeNumber ?? "",
      },
      requestedByUserId: row.requestedByUserId,
      enteredByPayroll: isPayrollBankChange(row.changes),
      people: didSteps(names, [
        { action: isPayrollBankChange(row.changes) ? "Entered" : "Asked", userId: row.requestedByUserId, at: row.createdAt },
        { action: row.status === "WITHDRAWN" ? "Withdrawn" : decidedAction(row.status), userId: row.decidedByUserId, at: row.decidedAt },
      ]),
    };
  });
}

export type MyChangeRequests = {
  requests: ChangeRequestRow[];
  payAccounts: CurrentPayAccount[];
  /** Banks staff can choose: active, selectable, and with a routing code (added later = listed later). */
  banks: PayBankOption[];
  contacts: {
    phone: string | null;
    emergencyContactName: string | null;
    emergencyContactRelationship: string | null;
    emergencyContactPhone: string | null;
    /** All emergency contacts, primary first. */
    emergencyContacts: EmergencyContact[];
  };
  personal: Record<PersonalField, string | null>;
};

/** My Profile: your requests (pending first, then the last few decided) and what's on file now. */
export async function getMyChangeRequests(employeeId: string): Promise<MyChangeRequests | null> {
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    include: { emergencyContacts: EMERGENCY_CONTACTS_SELECT },
  });
  if (!employee) return null;
  const [requests, accounts] = await Promise.all([
    prisma.employeeChangeRequest.findMany({
      where: { employeeId },
      orderBy: [{ createdAt: "desc" }],
      take: 10,
    }),
    loadCurrentPayAccounts(employeeId),
  ]);
  const banks = await loadPayBankOptions();
  const rows = await toRows(requests, false);
  rows.sort((a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING"));
  return {
    requests: rows,
    payAccounts: accounts,
    banks,
    contacts: {
      phone: employee.phone,
      emergencyContactName: employee.emergencyContactName,
      emergencyContactRelationship: employee.emergencyContactRelationship,
      emergencyContactPhone: employee.emergencyContactPhone,
      emergencyContacts: resolveEmergencyContacts({ ...employee, contacts: employee.emergencyContacts }),
    },
    personal: {
      firstName: employee.firstName,
      middleName: employee.middleName,
      lastName: employee.lastName,
      preferredName: employee.preferredName,
      dateOfBirth: employee.dateOfBirth ? employee.dateOfBirth.toISOString().slice(0, 10) : null,
      personalEmail: employee.personalEmail,
      address: employee.address,
      nisNumber: maskForDisplay("nisNumber", employee.nisNumber),
      birNumber: maskForDisplay("birNumber", employee.birNumber),
      idType: employee.idType,
      idNumber: maskForDisplay("idNumber", employee.idNumber),
    },
  };
}

/** HR (PERSONAL) or payroll (BANK) queue: pending first, then the last 30 decided. */
export async function getChangeRequestQueue(organizationId: string, kind: "PERSONAL" | "BANK"): Promise<{
  pending: ChangeRequestRow[];
  decided: ChangeRequestRow[];
}> {
  const [pending, decided] = await Promise.all([
    prisma.employeeChangeRequest.findMany({
      where: { organizationId, kind, status: "PENDING" },
      orderBy: [{ createdAt: "asc" }],
    }),
    prisma.employeeChangeRequest.findMany({
      where: { organizationId, kind, status: { not: "PENDING" } },
      orderBy: [{ decidedAt: "desc" }],
      take: 30,
    }),
  ]);
  return { pending: await toRows(pending, true), decided: await toRows(decided, true) };
}

/** One waiting personal details change, as Change requests shows it (HR only: the caller checks). */
export async function getPendingPersonalChange(organizationId: string, id: string): Promise<ChangeRequestRow | null> {
  const request = await prisma.employeeChangeRequest.findFirst({
    where: { id, organizationId, kind: "PERSONAL", status: "PENDING" },
  });
  return request ? ((await toRows([request], true))[0] ?? null) : null;
}

/** The bank change waiting for this person, shown on their pay setup page. */
export async function getWaitingBankChange(organizationId: string, employeeId: string): Promise<(ChangeRequestRow & { employeeHasSignIn: boolean }) | null> {
  const [request, signIns] = await Promise.all([
    prisma.employeeChangeRequest.findFirst({ where: { organizationId, employeeId, kind: "BANK", status: "PENDING" }, orderBy: { createdAt: "desc" } }),
    prisma.user.count({ where: { employeeId, isActive: true } }),
  ]);
  if (!request) return null;
  const [row] = await toRows([request], false);
  return row ? { ...row, employeeHasSignIn: signIns > 0 } : null;
}

export async function countPendingChangeRequests(organizationId: string, kind: "PERSONAL" | "BANK"): Promise<number> {
  return prisma.employeeChangeRequest.count({ where: { organizationId, kind, status: "PENDING" } });
}

export type PayBankOption = { id: string; name: string; group: string };

const INSTITUTION_GROUP: Record<string, string> = {
  COMMERCIAL_BANK: "Banks",
  CREDIT_UNION: "Credit unions",
};

/** Banks with a routing code (ACH needs it), for the bank change form. */
export async function loadPayBankOptions(): Promise<PayBankOption[]> {
  const rows = await prisma.financialInstitution.findMany({
    where: { isActive: true, archivedAt: null, isSelectableForEmployees: true, routingCode: { not: null } },
    select: { id: true, displayName: true, institutionType: true, routingCode: true },
    orderBy: { displayName: "asc" },
  });
  return rows
    .filter((row) => row.routingCode && row.routingCode.trim())
    .map((row) => ({ id: row.id, name: row.displayName, group: INSTITUTION_GROUP[row.institutionType] ?? "Other institutions" }));
}

/** The accounts the employee is paid into now, with each extra account's fixed amount. */
export async function loadCurrentPayAccounts(employeeId: string): Promise<CurrentPayAccount[]> {
  const accounts = await prisma.employeeBankAccount.findMany({
    where: { employeeId, isActive: true },
    orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
    select: {
      id: true,
      bankName: true,
      accountNumberLastFour: true,
      isPrimary: true,
      allocations: { where: { isActive: true }, select: { fixedAmount: true, receivesRemainder: true }, take: 1 },
    },
  });
  return accounts.map((row) => {
    const allocation = row.allocations[0];
    const isPrimary = row.isPrimary || Boolean(allocation?.receivesRemainder);
    return {
      id: row.id,
      bankName: row.bankName,
      last4: row.accountNumberLastFour,
      isPrimary,
      fixedAmount: isPrimary || allocation?.fixedAmount == null ? null : Number(allocation.fixedAmount),
    };
  });
}
