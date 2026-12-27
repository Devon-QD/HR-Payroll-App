/**
 * Which page each stored setting is changed on. Advanced settings shows every
 * stored value, but a value listed here can only be changed on its own page,
 * where it is checked first. A value that is not listed has no page of its
 * own and stays editable there. Client-safe.
 */
export type SettingOwner = { label: string; href: string };

const APPEARANCE: SettingOwner = { label: "Branding & sign-in page", href: "/administration/appearance" };
const SECURITY: SettingOwner = { label: "Security switches", href: "/settings/security" };
const APPROVALS: SettingOwner = { label: "Approval routes", href: "/settings/approvals" };

const SETTING_OWNERS: Readonly<Record<string, SettingOwner>> = {
  "organization.logo": APPEARANCE,
  "ui.area_colours": APPEARANCE,
  "ui.brand_accent": APPEARANCE,
  "ui.celebrations": APPEARANCE,
  // Read-only now: the starting choice for people who have not picked their own in Customise Home.
  "ui.home_alert_rotation": APPEARANCE,
  "ui.login_backdrop": APPEARANCE,
  "ui.motion": APPEARANCE,
  "ui.theme_palette": APPEARANCE,
  "identity.mfa_required": SECURITY,
  "security.mfa": SECURITY,
  "records.deletion": SECURITY,
  "appraisal.workflow": { label: "Approval routes → Performance appraisal", href: "/settings/approvals/people-appraisal" },
  "approval_policy.payment_batch": { label: "Approval routes → Salary payment file", href: "/settings/approvals/payroll-payment_batch" },
  "approval_policy.payroll_run": { label: "Approval routes → Pay run", href: "/settings/approvals/payroll-run" },
  "approval_policy.td4": { label: "Approval routes → TD4 certificates", href: "/settings/approvals/payroll-td4" },
  "contracts.workflow": { label: "Approval routes → Employment contract", href: "/settings/approvals/contract-employment" },
  "expense.workflow": { label: "Approval routes → Expense claim", href: "/settings/approvals/expense-claim" },
  "registry.requisition_workflow": { label: "Approval routes → Requisition", href: "/settings/approvals/registry-requisition" },
  "leave.workflow": APPROVALS,
  "workflow.governance": { label: "Approval policy", href: "/governance/settings" },
  "workflow.notices": { label: "Approval policy", href: "/governance/settings" },
  "workflow.engine": { label: "Reminders & escalation", href: "/people/leave/workflow/routing" },
  "leave.forfeiture": { label: "Leave rules", href: "/people/leave/rules" },
  "leave.rules": { label: "Leave rules", href: "/people/leave/rules" },
  "leave.calendar_visibility": { label: "Who sees whose leave", href: "/people/leave/visibility" },
  "leave.year": { label: "Leave year", href: "/people/leave/year" },
  "leave.bradfordBands": { label: "Absence patterns", href: "/people/leave/absence-patterns" },
  "hr.assumption_of_duty": { label: "Duty forms", href: "/people/leave/duty" },
  "hr.documentExpiryReminders": { label: "Employment setup → Document expiry reminders", href: "/settings/employment" },
  "hr.probationWarningDays": { label: "Employment setup → Probation ending warning", href: "/settings/employment" },
  "setup.checklist": { label: "Get set up", href: "/settings/setup" },
  "backup.offsite": { label: "Backups", href: "/settings/backups" },
  "helpdesk.settings": { label: "Help desk", href: "/settings/help-desk" },
  "messages.enabled": { label: "Direct messages", href: "/administration/messages" },
  "notifications.phone_alerts": { label: "Phone alerts", href: "/administration/notifications/phone" },
  "notifications.digest": { label: "Daily digest", href: "/administration/notifications/email/digest" },
  "notifications.smtp": { label: "Mail server", href: "/administration/notifications/email/setup" },
  "payroll.accounting_export": { label: "Accounting export", href: "/payroll/settings/accounting" },
  "payroll.ach.export_settings": { label: "ACH salary file", href: "/payroll/settings/ach" },
  "payroll.employer_filing": { label: "Employer details", href: "/payroll/settings/filing" },
  "payroll.payslip.appearance": { label: "Payslip appearance", href: "/payroll/settings/payslip-appearance" },
  "payroll.td4_mapping": { label: "TD4 pay items", href: "/payroll/settings/td4" },
  "payroll.recordRetention": SECURITY,
  "registry.settings": { label: "Registry set-up", href: "/settings/registry" },
};

/** The page that changes this setting, or null when it has none. */
export function settingOwner(settingCode: string): SettingOwner | null {
  return Object.hasOwn(SETTING_OWNERS, settingCode) ? SETTING_OWNERS[settingCode]! : null;
}

/** Still stored from an earlier version, but nothing reads it now. */
const RETIRED = new Set(["ui.login_layout"]);

export const isRetiredSetting = (settingCode: string): boolean => RETIRED.has(settingCode);

/** Only the settings in use that have no page of their own. */
export const isEditableInAdvanced = (settingCode: string): boolean =>
  !isRetiredSetting(settingCode) && settingOwner(settingCode) === null;

export const OWNED_SETTING_CODES: readonly string[] = Object.keys(SETTING_OWNERS);
