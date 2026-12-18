/**
 * Help desk catalogue (client-safe): the three desks, their categories, and
 * the built-in response-time targets. Targets can be overridden per category
 * in Settings (`helpdesk.settings`); categories themselves are fixed here.
 */

export type DeskCode = "HR" | "ACCOUNTS" | "ASSETS";

export const DESKS: { code: DeskCode; label: string; short: string; description: string; permission: string }[] = [
  {
    code: "HR",
    label: "HR desk",
    short: "HR",
    description: "Letters and certificates, your personal details, leave and policy questions, confidential concerns.",
    permission: "desk.hr.handle",
  },
  {
    code: "ACCOUNTS",
    label: "Accounts desk",
    short: "Accounts",
    description: "Payslips, deductions, NIS and PAYE, reimbursements.",
    permission: "desk.accounts.handle",
  },
  {
    code: "ASSETS",
    label: "Assets desk",
    short: "Assets",
    description: "Problems with equipment, requests for equipment, returns.",
    permission: "desk.assets.handle",
  },
];

export const DESK_BY_CODE = Object.fromEntries(DESKS.map((d) => [d.code, d])) as Record<
  DeskCode,
  (typeof DESKS)[number]
>;

export const CONFIDENTIAL_PERMISSION = "desk.confidential";
export const DESK_SETTINGS_PERMISSION = "desk.settings";

export type DeskCategory = {
  code: string;
  desk: DeskCode;
  label: string;
  hint: string;
  /** Routed only to confidential handlers; kept out of shared queues and reports. */
  confidential: boolean;
  /** Built-in targets, in working days. */
  firstReplyDays: number;
  resolutionDays: number;
  /** "Generate letter" suggested action on the desk side. */
  suggestsLetter?: boolean;
  /** "Issue supplies" suggested action on the desk side (consumables). */
  suggestsSupplies?: boolean;
};

export const DESK_CATEGORIES: DeskCategory[] = [
  {
    code: "LETTERS",
    desk: "HR",
    label: "Letters & certificates",
    hint: "Job letter, salary letter, certificate of service…",
    confidential: false,
    firstReplyDays: 1,
    resolutionDays: 3,
    suggestsLetter: true,
  },
  {
    code: "PERSONAL_DETAILS",
    desk: "HR",
    label: "Personal details",
    hint: "Address, emergency contact, name change…",
    confidential: false,
    firstReplyDays: 2,
    resolutionDays: 5,
  },
  {
    code: "LEAVE_QUESTION",
    desk: "HR",
    label: "Leave question",
    hint: "Balances, carry-over, leave rules",
    confidential: false,
    firstReplyDays: 1,
    resolutionDays: 3,
  },
  {
    code: "POLICY_QUESTION",
    desk: "HR",
    label: "Policy or other HR question",
    hint: "Anything else for HR",
    confidential: false,
    firstReplyDays: 2,
    resolutionDays: 5,
  },
  {
    code: "CONFIDENTIAL_GRIEVANCE",
    desk: "HR",
    label: "Confidential: grievance or workplace concern",
    hint: "Seen only by the HR handler you choose. HR can open a formal grievance from it.",
    confidential: true,
    firstReplyDays: 1,
    resolutionDays: 10,
  },
  {
    code: "CONFIDENTIAL_HEALTH",
    desk: "HR",
    label: "Confidential: health",
    hint: "Seen only by the HR handler you choose",
    confidential: true,
    firstReplyDays: 1,
    resolutionDays: 5,
  },
  {
    code: "PAYROLL_QUERY",
    desk: "ACCOUNTS",
    label: "Payroll or payslip query",
    hint: "Pay, allowances, a payslip that looks wrong",
    confidential: false,
    firstReplyDays: 1,
    resolutionDays: 5,
  },
  {
    code: "STATUTORY_QUERY",
    desk: "ACCOUNTS",
    label: "Deductions: NIS, PAYE, Health Surcharge",
    hint: "Statutory deductions and tax forms",
    confidential: false,
    firstReplyDays: 2,
    resolutionDays: 5,
  },
  {
    code: "ACCOUNTS_OTHER",
    desk: "ACCOUNTS",
    label: "Other Accounts question",
    hint: "Refunds, queries, anything else for Accounts. To claim money you spent for work, use an expense claim.",
    confidential: false,
    firstReplyDays: 2,
    resolutionDays: 5,
  },
  {
    code: "ASSET_PROBLEM",
    desk: "ASSETS",
    label: "Problem with equipment",
    hint: "Something assigned to you is broken or missing",
    confidential: false,
    firstReplyDays: 1,
    resolutionDays: 3,
  },
  {
    code: "ASSET_REQUEST",
    desk: "ASSETS",
    label: "Request equipment",
    hint: "Something you need for your work",
    confidential: false,
    firstReplyDays: 2,
    resolutionDays: 10,
  },
  {
    code: "SUPPLY_REQUEST",
    desk: "ASSETS",
    label: "Request supplies",
    hint: "Toner, paper, stationery or other supplies",
    confidential: false,
    firstReplyDays: 1,
    resolutionDays: 2,
    suggestsSupplies: true,
  },
  {
    code: "ASSET_RETURN",
    desk: "ASSETS",
    label: "Return or hand over equipment",
    hint: "Returning or passing on an item",
    confidential: false,
    firstReplyDays: 2,
    resolutionDays: 5,
  },
];

export const CATEGORY_BY_CODE = new Map(DESK_CATEGORIES.map((c) => [c.code, c]));

export function categoriesFor(desk: DeskCode): DeskCategory[] {
  return DESK_CATEGORIES.filter((c) => c.desk === desk);
}

export function parseDesk(value: unknown): DeskCode | null {
  return value === "HR" || value === "ACCOUNTS" || value === "ASSETS" ? value : null;
}

export function categoryLabel(code: string): string {
  return CATEGORY_BY_CODE.get(code)?.label ?? code;
}

/** Desks the viewer handles, from their permissions. */
export function handledDesks(permissions: readonly string[]): DeskCode[] {
  return DESKS.filter((d) => permissions.includes(d.permission)).map((d) => d.code);
}

export const TICKET_SUBJECT_MAX = 140;
export const TICKET_BODY_MAX = 5000;
