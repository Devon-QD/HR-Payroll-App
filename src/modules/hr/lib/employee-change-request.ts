/**
 * Employee self-service changes (owner decisions, 3 Dec 2026).
 *
 * - Contacts (phone, emergency contact) save straight away, with an audit
 *   entry.
 * - Personal details (legal and preferred name, date of birth, address,
 *   personal email, identity numbers) are a request HR approves. Personal
 *   email is here, not with contacts, because it is the sign-in address.
 * - Bank details are a request payroll approves, no sooner than three
 *   working days after it was made; the employee and payroll are alerted
 *   at once so an unexpected change can be stopped.
 * - Nobody decides their own request or a request about themselves.
 *
 * Client-safe and pure.
 */

export const CONTACT_FIELDS = [
  "phone",
  "emergencyContactName",
  "emergencyContactRelationship",
  "emergencyContactPhone",
] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

export const PERSONAL_FIELDS = [
  "firstName",
  "middleName",
  "lastName",
  "preferredName",
  "dateOfBirth",
  "personalEmail",
  "address",
  "nisNumber",
  "birNumber",
  "idType",
  "idNumber",
] as const;
export type PersonalField = (typeof PERSONAL_FIELDS)[number];

export const IDENTITY_FIELDS: ReadonlySet<PersonalField> = new Set(["nisNumber", "birNumber", "idNumber"]);

export const FIELD_LABELS: Record<ContactField | PersonalField, string> = {
  phone: "Phone",
  emergencyContactName: "Emergency contact name",
  emergencyContactRelationship: "Emergency contact relationship",
  emergencyContactPhone: "Emergency contact phone",
  firstName: "First name",
  middleName: "Middle name",
  lastName: "Last name",
  preferredName: "Preferred name",
  dateOfBirth: "Date of birth",
  personalEmail: "Personal email (sign-in)",
  address: "Address",
  nisNumber: "NIS number",
  birNumber: "BIR number",
  idType: "ID type",
  idNumber: "ID number",
};

export const ID_TYPES = ["NATIONAL_ID", "DRIVERS_PERMIT", "NON_NATIONAL"] as const;
export type IdType = (typeof ID_TYPES)[number];

export const ID_TYPE_LABELS: Record<IdType, string> = {
  NATIONAL_ID: "National ID",
  DRIVERS_PERMIT: "Driver's permit",
  NON_NATIONAL: "Passport / foreign ID",
};

export const BANK_WAIT_WORKING_DAYS = 3;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type FieldChange = { from: string | null; to: string | null };
export type PersonalChanges = Partial<Record<PersonalField, FieldChange>>;

function clean(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

/** Contact values ready to save, or field errors. */
export function validateContactDetails(
  input: Partial<Record<ContactField, string | null>>,
): { ok: true; values: Record<ContactField, string | null> } | { ok: false; fieldErrors: Partial<Record<ContactField, string>> } {
  const values = Object.fromEntries(CONTACT_FIELDS.map((field) => [field, clean(input[field])])) as Record<
    ContactField,
    string | null
  >;
  const fieldErrors: Partial<Record<ContactField, string>> = {};
  for (const field of ["phone", "emergencyContactPhone"] as const) {
    const value = values[field];
    if (value && !/^[+()\d\s.-]{7,20}$/.test(value)) fieldErrors[field] = "Enter a phone number (digits, spaces, + or -).";
  }
  for (const field of CONTACT_FIELDS) {
    if ((values[field]?.length ?? 0) > 200) fieldErrors[field] = "Keep this under 200 characters.";
  }
  return Object.keys(fieldErrors).length ? { ok: false, fieldErrors } : { ok: true, values };
}

/**
 * Only the fields that actually change, checked the way the HR employee form
 * checks them. `current` is today's record (dates as YYYY-MM-DD).
 */
export function buildPersonalChanges(
  current: Partial<Record<PersonalField, string | null>>,
  proposed: Partial<Record<PersonalField, string | null>>,
  today: string,
): { ok: true; changes: PersonalChanges } | { ok: false; message: string; fieldErrors?: Partial<Record<PersonalField, string>> } {
  const fieldErrors: Partial<Record<PersonalField, string>> = {};
  const changes: PersonalChanges = {};

  for (const field of PERSONAL_FIELDS) {
    if (!(field in proposed)) continue;
    const to = clean(proposed[field]);
    const from = clean(current[field]);
    if (to === from) continue;
    changes[field] = { from, to };
  }

  const value = (field: PersonalField) =>
    field in changes ? (changes[field]?.to ?? null) : clean(current[field]);

  if ("firstName" in changes && !value("firstName")) fieldErrors.firstName = "First name is required.";
  if ("lastName" in changes && !value("lastName")) fieldErrors.lastName = "Last name is required.";
  const dob = value("dateOfBirth");
  if ("dateOfBirth" in changes && dob) {
    if (!DATE_PATTERN.test(dob)) fieldErrors.dateOfBirth = "Enter a valid date of birth.";
    else if (dob > today) fieldErrors.dateOfBirth = "Date of birth cannot be in the future.";
  }
  const email = value("personalEmail");
  if ("personalEmail" in changes) {
    if (!email) fieldErrors.personalEmail = "Your personal email is how you sign in, so it can't be blank.";
    else if (!EMAIL_PATTERN.test(email)) fieldErrors.personalEmail = "Enter a valid email address.";
  }
  const idType = value("idType");
  if (idType && !(ID_TYPES as readonly string[]).includes(idType)) fieldErrors.idType = "Choose an ID type.";
  if (("idNumber" in changes || "idType" in changes) && value("idNumber") && !idType) {
    fieldErrors.idType = "Choose the ID type for this number.";
  }
  if (("idNumber" in changes || "idType" in changes) && idType && !value("idNumber")) {
    fieldErrors.idNumber = "Enter the ID number for this ID type.";
  }

  if (Object.keys(fieldErrors).length) {
    return { ok: false, message: "Check the highlighted fields.", fieldErrors };
  }
  if (Object.keys(changes).length === 0) {
    return { ok: false, message: "Nothing has changed." };
  }
  return { ok: true, changes };
}

/** Identity numbers show only their last 3 characters. */
export function maskForDisplay(field: PersonalField, value: string | null): string | null {
  if (value == null) return null;
  if (!IDENTITY_FIELDS.has(field)) return value;
  return value.length <= 3 ? "•••" : `${"•".repeat(Math.min(6, value.length - 3))}${value.slice(-3)}`;
}

export type BankRequestValues = {
  financialInstitutionId: string;
  bankName: string;
  routingNumber: string | null;
  branchName: string | null;
  accountHolderName: string;
  accountType: "SAVINGS" | "CHEQUING" | "CURRENT" | "CREDIT_UNION_SHARES" | "OTHER";
  /** Encrypted (`v1:`) in storage. */
  accountNumber: string;
  accountNumberLastFour: string;
};

export function validateBankAccountNumber(
  accountNumber: string,
  confirm: string,
): { ok: true; value: string } | { ok: false; message: string } {
  const value = accountNumber.replace(/[\s-]/g, "");
  if (!/^\d{4,20}$/.test(value)) return { ok: false, message: "Enter the account number: 4 to 20 digits." };
  if (value !== confirm.replace(/[\s-]/g, "")) return { ok: false, message: "The two account numbers don't match." };
  return { ok: true, value };
}

export type DecisionActor = {
  userId: string;
  employeeId: string | null;
  canDecidePersonal: boolean;
  canDecideBank: boolean;
};

export type DecisionSubject = {
  kind: "PERSONAL" | "BANK";
  status: string;
  employeeId: string;
  requestedByUserId: string;
  availableFrom: Date | null;
};

/** Why this person can't approve or reject now, or null when they can. */
export function decisionBlocker(request: DecisionSubject, actor: DecisionActor, now: Date): string | null {
  if (request.status !== "PENDING") return "This request has already been decided.";
  if (request.kind === "PERSONAL" && !actor.canDecidePersonal) return "Only HR can decide changes to personal details.";
  if (request.kind === "BANK" && !actor.canDecideBank) return "Only payroll can decide bank account changes.";
  if (actor.userId === request.requestedByUserId || (actor.employeeId && actor.employeeId === request.employeeId)) {
    return "You can't decide a change to your own record.";
  }
  return null;
}

/** Bank changes: approving waits until `availableFrom`; rejecting never waits. */
export function approvalWaitBlocker(request: DecisionSubject, now: Date): string | null {
  if (request.kind !== "BANK" || !request.availableFrom) return null;
  return now < request.availableFrom
    ? "Bank changes can be approved 3 working days after they're requested, so the employee can stop one they didn't make."
    : null;
}

// ---------------------------------------------------------------------------
// Bank changes: several accounts (salary split) and a supporting document
// ---------------------------------------------------------------------------

/** Main account plus up to three more. */
export const MAX_BANK_REQUEST_ACCOUNTS = 4;
export const BANK_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const BANK_DOCUMENT_MIME_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

/**
 * One account in a bank change. The main account receives the rest of the
 * pay; every other account receives a fixed amount each pay.
 */
export type BankRequestAccount = BankRequestValues & { isPrimary: boolean; fixedAmount: number | null };

export type BankRequestChanges = { version: 2; accounts: BankRequestAccount[] };

/** Accounts in a stored request, whether sent before splits (one account) or after. */
export function bankRequestAccounts(changes: unknown): BankRequestAccount[] {
  if (changes && typeof changes === "object" && (changes as { version?: unknown }).version === 2) {
    const list = (changes as { accounts?: unknown }).accounts;
    return Array.isArray(list) ? (list as BankRequestAccount[]) : [];
  }
  if (changes && typeof changes === "object" && "accountNumberLastFour" in (changes as object)) {
    return [{ ...(changes as BankRequestValues), isPrimary: true, fixedAmount: null }];
  }
  return [];
}

/** Problems with the split: one main account, a positive fixed amount for each other, no account twice. */
export function validateBankSplit(accounts: { isPrimary: boolean; fixedAmount: number | null; accountNumberLastFour: string; bankName: string }[]): string | null {
  if (accounts.length === 0) return "Add the account you want to be paid into.";
  if (accounts.length > MAX_BANK_REQUEST_ACCOUNTS) return `Use at most ${MAX_BANK_REQUEST_ACCOUNTS} accounts.`;
  if (accounts.filter((a) => a.isPrimary).length !== 1) return "Choose one main account to receive the rest of your pay.";
  for (const account of accounts) {
    if (account.isPrimary) continue;
    if (account.fixedAmount === null || !Number.isFinite(account.fixedAmount) || account.fixedAmount <= 0) {
      return "Enter how much goes to each extra account every pay.";
    }
    if (Math.round(account.fixedAmount * 100) !== account.fixedAmount * 100) return "Amounts can have at most two decimals.";
  }
  const keys = accounts.map((a) => `${a.bankName}|${a.accountNumberLastFour}`);
  if (new Set(keys).size !== keys.length) return "The same account is listed twice.";
  return null;
}

/** "Rest of pay" or "500.00 each pay". */
export function bankShareLabel(account: { isPrimary: boolean; fixedAmount: number | null }): string {
  return account.isPrimary ? "rest of pay" : `${(account.fixedAmount ?? 0).toFixed(2)} each pay`;
}

// ---------------------------------------------------------------------------
// Bank changes, two clear actions (v0.43.0): change one account, or add one
// ---------------------------------------------------------------------------

export type BankChangeMode = "REPLACE" | "ADD";

/** An account the employee is paid into now (display data only). */
export type CurrentPayAccount = {
  id: string;
  bankName: string;
  last4: string;
  isPrimary: boolean;
  /** Fixed amount each pay for extra accounts; null for the main account. */
  fixedAmount: number | null;
};

export type BankChangeRequest = {
  version: 3;
  mode: BankChangeMode;
  /** REPLACE: the account being changed (null when there was none on file). */
  target: CurrentPayAccount | null;
  account: BankRequestAccount;
};

export function isBankChangeRequest(changes: unknown): changes is BankChangeRequest {
  return Boolean(changes && typeof changes === "object" && (changes as { version?: unknown }).version === 3);
}

export type PlannedAccount =
  | { source: "existing"; id: string; isPrimary: boolean; fixedAmount: number | null }
  | { source: "new"; isPrimary: boolean; fixedAmount: number | null };

/**
 * The full set of accounts after applying a change to what is on file now.
 * REPLACE: the new account takes the target's place (main stays main; an
 * extra keeps its amount unless a new one was given). ADD: the new account
 * is appended with its fixed amount. Errors when the target is gone.
 */
export function planBankChange(
  current: readonly CurrentPayAccount[],
  change: Pick<BankChangeRequest, "mode" | "target"> & { account: { fixedAmount: number | null } },
): { ok: true; accounts: PlannedAccount[] } | { ok: false; message: string } {
  const existing: PlannedAccount[] = current.map((a) => ({ source: "existing", id: a.id, isPrimary: a.isPrimary, fixedAmount: a.isPrimary ? null : a.fixedAmount }));
  if (change.mode === "ADD") {
    if (current.length === 0) return { ok: true, accounts: [{ source: "new", isPrimary: true, fixedAmount: null }] };
    if (change.account.fixedAmount === null || !(change.account.fixedAmount > 0)) {
      return { ok: false, message: "Enter how much goes to the new account each pay." };
    }
    if (current.length >= MAX_BANK_REQUEST_ACCOUNTS) return { ok: false, message: `You can be paid into at most ${MAX_BANK_REQUEST_ACCOUNTS} accounts.` };
    return { ok: true, accounts: [...existing, { source: "new", isPrimary: false, fixedAmount: change.account.fixedAmount }] };
  }
  if (!change.target) {
    if (current.length > 0) return { ok: false, message: "Choose the account you want to change." };
    return { ok: true, accounts: [{ source: "new", isPrimary: true, fixedAmount: null }] };
  }
  const index = current.findIndex((a) => a.id === change.target!.id);
  if (index < 0) return { ok: false, message: "The account being changed is no longer on file. Ask the employee to send the change again." };
  const target = current[index]!;
  const accounts = [...existing];
  accounts[index] = {
    source: "new",
    isPrimary: target.isPrimary,
    fixedAmount: target.isPrimary ? null : (change.account.fixedAmount ?? target.fixedAmount),
  };
  return { ok: true, accounts };
}
