/**
 * What each built-in role allows, in plain words. Shown on the Roles list,
 * the role page and beside the role picker.
 *
 * Every line names the permissions behind it, and role-explanations.test.ts
 * checks them against the role templates: a "can" line needs all of its
 * permissions, a "cannot" line none of them. Change a role's access and the
 * test says which sentence is no longer true.
 */

export type RoleExplanationLine = {
  text: string;
  /** Permissions behind the line. */
  permissions?: readonly string[];
  /** Set instead when a rule in the code, not a permission, decides it. */
  rule?: string;
};

export type RoleExplanation = {
  /** One line: who the role is for. */
  summary: string;
  can: readonly RoleExplanationLine[];
  cannot: readonly RoleExplanationLine[];
};

const SEE_PAYROLL = ["payroll.view", "payroll.manage"] as const;
const HR_FILES = ["people.manage", "contracts.view", "contracts.manage"] as const;
const PRIVATE_HR = ["leave.medical.view", "cases.manage", "desk.confidential"] as const;

/** Built-in roles in the order they are listed: least access first. */
export const ROLE_EXPLANATIONS: Readonly<Record<string, RoleExplanation>> = {
  EMPLOYEE: {
    summary: "For everyone. Their own information only.",
    can: [
      { text: "See their own profile and payslips", permissions: ["people.profile.view_own"] },
      { text: "Ask for leave and follow their requests", permissions: ["leave.request"] },
      { text: "Send and read their own messages", permissions: ["messages.use"] },
      { text: "Ask for stock, such as stationery", permissions: ["inventory.request"] },
    ],
    cannot: [
      { text: "See other people's records", permissions: ["people.directory.view", ...HR_FILES] },
      { text: "See anyone else's pay", permissions: SEE_PAYROLL },
    ],
  },
  SUPERVISOR: {
    summary: "For anyone who leads a team or a department.",
    can: [
      { text: "Approve or decline leave for the people who report to them", permissions: ["leave.approve"] },
      { text: "See the staff directory", permissions: ["people.directory.view"] },
      { text: "See birthdays and work anniversaries", permissions: ["people.occasions.view"] },
    ],
    cannot: [
      { text: "See anyone's pay", permissions: [...SEE_PAYROLL, "contracts.remuneration.view"] },
      { text: "Open contracts or change staff records", permissions: HR_FILES },
      { text: "See medical documents or disciplinary cases", permissions: PRIVATE_HR },
    ],
  },
  HR_OFFICER: {
    summary: "For HR. Looks after staff records, contracts and leave.",
    can: [
      { text: "Add and change staff records", permissions: ["people.manage"] },
      { text: "See and change contracts, including salaries", permissions: ["contracts.manage", "contracts.remuneration.view"] },
      { text: "Manage everyone's leave and the leave rules", permissions: ["leave.manage", "leave.approve"] },
      { text: "See medical documents, disciplinary cases and confidential HR requests", permissions: PRIVATE_HR },
      { text: "Write and publish announcements", permissions: ["announcements.publish"] },
      { text: "See reports, assets and stock", permissions: ["reports.view", "assets.view", "inventory.view"] },
    ],
    cannot: [
      { text: "Open or run payroll", permissions: SEE_PAYROLL },
      { text: "Change assets or stock", permissions: ["assets.manage", "inventory.adjust"] },
      { text: "Give people roles", permissions: ["identity.role.manage", "administration.manage"] },
    ],
  },
  PAYROLL_ACCOUNTS_OFFICER: {
    summary: "For payroll and accounts. Prepares pay; someone else approves it.",
    can: [
      { text: "Prepare pay runs", permissions: ["payroll.manage", "payroll.pay_runs.prepare"] },
      { text: "Set up each person's pay, tax and bank details", permissions: ["payroll.setup", "payroll.tax_profile.manage", "payroll.bank_accounts.update"] },
      { text: "See full bank account numbers", permissions: ["payroll.bank_accounts.view_sensitive"] },
      { text: "Prepare payments and make the bank file", permissions: ["payroll.payment_batches.prepare", "payroll.ach.generate"] },
      { text: "Answer Accounts help requests", permissions: ["desk.accounts.handle"] },
    ],
    cannot: [
      {
        text: "Approve pay runs, payments or tax adjustments",
        permissions: [
          "payroll.pay_runs.approve",
          "payroll.payment_batches.approve",
          "payroll.statutory_override.approve",
          "payroll.tax_adjustments.approve",
        ],
      },
      { text: "Open contracts or change staff records", permissions: HR_FILES },
    ],
  },
  FINANCE_MANAGER: {
    summary: "For whoever signs off pay. Checks and approves it.",
    can: [
      { text: "See all payroll", permissions: ["payroll.view"] },
      { text: "Approve pay runs", permissions: ["payroll.pay_runs.approve"] },
      { text: "Approve payments to the bank", permissions: ["payroll.payment_batches.approve"] },
      { text: "Approve tax adjustments", permissions: ["payroll.tax_adjustments.approve", "payroll.statutory_override.approve"] },
      { text: "See reports, with pay totals", permissions: ["reports.view"] },
    ],
    cannot: [
      { text: "Prepare or change a pay run", permissions: ["payroll.manage", "payroll.pay_runs.prepare", "payroll.setup"] },
      { text: "See full bank account numbers", permissions: ["payroll.bank_accounts.view_sensitive"] },
      { text: "Open contracts or change staff records", permissions: HR_FILES },
    ],
  },
  EXECUTIVE: {
    summary: "For senior leaders. The big picture, without private records.",
    can: [
      { text: "See reports, with pay totals", permissions: ["reports.view"] },
      { text: "See who is on leave across the organisation", permissions: ["leave.view_all"] },
      { text: "See the staff directory, birthdays and anniversaries", permissions: ["people.directory.view", "people.occasions.view"] },
    ],
    cannot: [
      { text: "See one person's pay", permissions: [...SEE_PAYROLL, "contracts.remuneration.view"] },
      { text: "Open contracts or change staff records", permissions: HR_FILES },
      { text: "Approve leave, unless they are a Manager too", permissions: ["leave.approve"] },
    ],
  },
  ASSET_OFFICER: {
    summary: "For whoever looks after equipment and stock.",
    can: [
      { text: "Register, give out, take back and dispose of assets", permissions: ["assets.manage"] },
      { text: "Receive, issue, move and count stock", permissions: ["inventory.receive", "inventory.issue", "inventory.transfer", "inventory.stocktake"] },
      { text: "Correct stock and see what it cost", permissions: ["inventory.adjust", "inventory.cost.view"] },
      { text: "Answer Assets help requests", permissions: ["desk.assets.handle"] },
    ],
    cannot: [
      { text: "Open the staff directory or staff records", permissions: ["people.directory.view", ...HR_FILES] },
      { text: "See anyone's pay", permissions: [...SEE_PAYROLL, "contracts.remuneration.view"] },
    ],
  },
  AUDITOR: {
    summary: "For auditors. Looks at almost everything, changes nothing.",
    can: [
      { text: "See payroll and tax records", permissions: ["payroll.view", "payroll.employee_year.view"] },
      { text: "See contracts, including salaries", permissions: ["contracts.view", "contracts.remuneration.view"] },
      { text: "See assets and stock", permissions: ["assets.view", "inventory.view"] },
      { text: "See who has access, and the history of changes", permissions: ["administration.view", "audit.view"] },
    ],
    cannot: [
      {
        text: "Change or approve anything",
        permissions: ["people.manage", "contracts.manage", "payroll.manage", "assets.manage", "administration.manage", "leave.approve", "payroll.pay_runs.approve"],
      },
      { text: "Download the history of changes", permissions: ["audit.export", "administration.manage"] },
      { text: "See full bank account numbers", permissions: ["payroll.bank_accounts.view_sensitive"] },
      { text: "See medical documents or disciplinary cases", permissions: PRIVATE_HR },
    ],
  },
  ADMINISTRATOR: {
    summary: "For whoever runs the app day to day. Settings and accounts, not pay.",
    can: [
      { text: "Change the organisation's settings", permissions: ["administration.manage"] },
      { text: "Open and close accounts, and reset passwords", permissions: ["identity.user.update", "identity.user.suspend"] },
      { text: "Give other people roles, including payroll and HR roles", permissions: ["identity.role.manage"] },
      { text: "See and download the history of changes", permissions: ["audit.view", "audit.export"] },
      { text: "Write and publish announcements", permissions: ["announcements.publish"] },
    ],
    cannot: [
      { text: "See or run payroll", permissions: SEE_PAYROLL },
      { text: "Open contracts or change staff records", permissions: HR_FILES },
      { text: "Change their own roles, or a System Administrator's account", rule: "role-change-policy, privilege-ceiling" },
      { text: "Download or restore backups, or install updates", rule: "isSystemAdmin" },
    ],
  },
  SYSTEM_ADMINISTRATOR: {
    summary: "Full access. Give this to as few people as you can.",
    can: [
      { text: "Do everything the other roles can, apart from the private HR items here", permissions: ["people.manage", "contracts.manage", "payroll.manage", "payroll.pay_runs.approve", "assets.manage", "administration.manage"] },
      { text: "Download and restore backups, and install updates", rule: "isSystemAdmin" },
      { text: "Run the Registry and its numbering", permissions: ["registry.manage", "registry.numbering.manage"] },
      { text: "Change approval steps and signing authority", permissions: ["governance.manage", "governance.authority.manage"] },
    ],
    cannot: [
      { text: "See medical documents, disciplinary cases or confidential HR requests", permissions: PRIVATE_HR },
      { text: "Approve a pay run they prepared, while the two-person rule is on", rule: "maker-checker" },
    ],
  },
};

const ORDER = Object.keys(ROLE_EXPLANATIONS);

export function roleExplanation(code: string): RoleExplanation | null {
  return ROLE_EXPLANATIONS[code] ?? null;
}

/** Built-in roles in explanation order, then the organisation's own by name. */
export function sortRolesForPeople<T extends { code: string; name: string }>(roles: readonly T[]): T[] {
  const rank = (code: string) => {
    const index = ORDER.indexOf(code);
    return index === -1 ? ORDER.length : index;
  };
  return [...roles].sort((a, b) => rank(a.code) - rank(b.code) || a.name.localeCompare(b.name));
}
