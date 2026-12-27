/**
 * Permission catalog and role templates synchronised by
 * `prisma/seed-access-roles.ts`. Kept free of Prisma / env side effects so
 * tests can assert the catalog covers every permission code used in code
 * (SYSTEM_ADMINISTRATOR is granted every catalog permission explicitly —
 * there is no runtime administrator bypass).
 */

export const permissions = [
  {
    code: "notification.view_own",
    name: "View own notifications",
    moduleKey: "notifications",
  },
  {
    code: "people.profile.view_own",
    name: "View own employee profile",
    moduleKey: "people",
  },
  {
    code: "people.directory.view",
    name: "View employee directory",
    moduleKey: "people",
  },
  {
    code: "people.occasions.view",
    name: "See birthdays and work anniversaries",
    moduleKey: "people",
  },
  {
    code: "people.manage",
    name: "Manage people records",
    moduleKey: "people",
  },
  {
    code: "leave.request",
    name: "Request and manage own leave",
    moduleKey: "leave",
  },
  {
    code: "leave.approve",
    name: "Approve leave requests",
    moduleKey: "leave",
  },
  {
    code: "leave.manage",
    name: "Manage leave configuration and HR leave confirmation",
    moduleKey: "leave",
  },
  {
    code: "leave.view_all",
    name: "See everyone's leave on Who's Out, whatever the visibility setting",
    moduleKey: "leave",
  },
  {
    code: "governance.view",
    name: "See the organisation chart, relationships, authority and workflows",
    moduleKey: "governance",
  },
  {
    code: "governance.manage",
    name: "Change relationships, positions and workflow rules",
    moduleKey: "governance",
  },
  {
    code: "governance.authority.manage",
    name: "Grant and end signing authority",
    moduleKey: "governance",
  },
  {
    code: "governance.workflow.publish",
    name: "Publish approval workflows and switch leave to them",
    moduleKey: "governance",
  },
  {
    code: "contracts.view",
    name: "View contracts",
    moduleKey: "contracts",
  },
  {
    code: "contracts.manage",
    name: "Manage contracts",
    moduleKey: "contracts",
  },
  {
    code: "contracts.remuneration.view",
    name: "View contract remuneration (salary, allowances, gratuity)",
    moduleKey: "contracts",
  },
  {
    code: "employment_config.view",
    name: "View employment configuration",
    moduleKey: "contracts",
  },
  {
    code: "employment_config.manage",
    name: "Edit employment configuration drafts, models and custom fields",
    moduleKey: "contracts",
  },
  {
    code: "employment_config.publish",
    name: "Publish employment configuration",
    moduleKey: "contracts",
  },
  {
    code: "assets.view",
    name: "View asset register",
    moduleKey: "assets",
  },
  {
    code: "assets.manage",
    name: "Manage assets and assignments",
    moduleKey: "assets",
  },
  {
    code: "inventory.view",
    name: "See inventory: items, stock and movements",
    moduleKey: "assets",
  },
  {
    code: "inventory.cost.view",
    name: "See inventory costs and stock value",
    moduleKey: "assets",
  },
  {
    code: "inventory.items.manage",
    name: "Register and edit inventory items, categories, units and suppliers",
    moduleKey: "assets",
  },
  {
    code: "inventory.receive",
    name: "Receive stock",
    moduleKey: "assets",
  },
  {
    code: "inventory.issue",
    name: "Issue stock",
    moduleKey: "assets",
  },
  {
    code: "inventory.request",
    name: "Request stock",
    moduleKey: "assets",
  },
  {
    code: "inventory.transfer",
    name: "Transfer stock between locations",
    moduleKey: "assets",
  },
  {
    code: "inventory.adjust",
    name: "Adjust, write off and reverse stock movements",
    moduleKey: "assets",
  },
  {
    code: "inventory.stocktake",
    name: "Count stock (stocktakes)",
    moduleKey: "assets",
  },
  {
    code: "inventory.stocktake.approve",
    name: "Approve stocktake corrections",
    moduleKey: "assets",
  },
  {
    code: "inventory.thresholds.manage",
    name: "Set stock levels and alert thresholds",
    moduleKey: "assets",
  },
  {
    code: "inventory.delete",
    name: "Archive, merge and delete inventory records",
    moduleKey: "assets",
  },
  {
    code: "inventory.export",
    name: "Export inventory reports",
    moduleKey: "assets",
  },
  {
    code: "inventory.audit.view",
    name: "See inventory change history",
    moduleKey: "assets",
  },
  {
    code: "inventory.settings",
    name: "Change inventory settings",
    moduleKey: "assets",
  },
  {
    code: "reports.view",
    name: "View reports",
    moduleKey: "reports",
  },
  {
    code: "payroll.view",
    name: "View payroll",
    moduleKey: "payroll",
  },
  {
    code: "payroll.setup",
    name: "Edit employee payroll profiles and readiness setup",
    moduleKey: "payroll",
  },
  {
    code: "payroll.manage",
    name: "Manage pay runs, posting, and statutory payroll settings",
    moduleKey: "payroll",
  },
  {
    code: "payroll.tax_profile.view",
    name: "View employee tax profiles and TD1",
    moduleKey: "payroll",
  },
  {
    code: "payroll.tax_profile.manage",
    name: "Edit employee tax profiles and TD1",
    moduleKey: "payroll",
  },
  {
    code: "payroll.prior_employment.manage",
    name: "Enter prior-employer YTD records",
    moduleKey: "payroll",
  },
  {
    code: "payroll.prior_employment.verify",
    name: "Verify prior-employer YTD records",
    moduleKey: "payroll",
  },
  {
    code: "payroll.statutory_override.request",
    name: "Request period statutory amount overrides",
    moduleKey: "payroll",
  },
  {
    code: "payroll.statutory_override.approve",
    name: "Approve period statutory amount overrides",
    moduleKey: "payroll",
  },
  {
    code: "payroll.employee_year.view",
    name: "View employee payroll tax-year ledger",
    moduleKey: "payroll",
  },
  {
    code: "payroll.tax_projection.view",
    name: "View employee annual PAYE projection",
    moduleKey: "payroll",
  },
  {
    code: "payroll.tax_projection.preview",
    name: "Preview employee annual PAYE projection",
    moduleKey: "payroll",
  },
  {
    code: "payroll.tax_projection.approve",
    name: "Approve employee annual PAYE projection",
    moduleKey: "payroll",
  },
  {
    code: "payroll.tax_projection.apply",
    name: "Apply approved PAYE projection to payroll",
    moduleKey: "payroll",
  },
  {
    code: "payroll.tax_adjustments.create",
    name: "Create employee tax-year adjustments",
    moduleKey: "payroll",
  },
  {
    code: "payroll.tax_adjustments.approve",
    name: "Approve employee tax-year adjustments",
    moduleKey: "payroll",
  },
  {
    code: "payroll.tax_treatment.override",
    name: "Override employee earning tax treatment",
    moduleKey: "payroll",
  },
  {
    code: "payroll.bank_accounts.view",
    name: "View employee bank accounts (masked)",
    moduleKey: "payroll",
  },
  {
    code: "payroll.bank_accounts.view_sensitive",
    name: "View full employee bank account numbers",
    moduleKey: "payroll",
  },
  {
    code: "payroll.bank_accounts.create",
    name: "Create employee bank accounts",
    moduleKey: "payroll",
  },
  {
    code: "payroll.bank_accounts.update",
    name: "Update employee bank accounts",
    moduleKey: "payroll",
  },
  {
    code: "payroll.bank_accounts.verify",
    name: "Verify employee bank accounts",
    moduleKey: "payroll",
  },
  {
    code: "payroll.bank_accounts.disable",
    name: "Disable employee bank accounts",
    moduleKey: "payroll",
  },
  {
    code: "payroll.allocations.manage",
    name: "Manage employee payroll deposit allocations",
    moduleKey: "payroll",
  },
  {
    code: "payroll.financial_institutions.manage",
    name: "Manage financial institution directory",
    moduleKey: "payroll",
  },
  {
    code: "payroll.bank_export_profiles.manage",
    name: "Manage bank export profiles (activate / safe fields)",
    moduleKey: "payroll",
  },
  {
    code: "payroll.payment_returns.manage",
    name: "Mark payment returns/rejects and resolve failed disbursements",
    moduleKey: "payroll",
  },
  {
    code: "payroll.payment_instructions.import",
    name: "Import employee payment instructions (bulk)",
    moduleKey: "payroll",
  },
  {
    code: "payroll.payment_batches.prepare",
    name: "Prepare and validate bank payment batches",
    moduleKey: "payroll",
  },
  {
    code: "payroll.payment_batches.approve",
    name: "Approve bank payment batches (checker)",
    moduleKey: "payroll",
  },
  {
    code: "payroll.payment_batches.export",
    name: "Export approved bank payment batches",
    moduleKey: "payroll",
  },
  {
    code: "payroll.ach.view",
    name: "View FCB ACH export preview and status",
    moduleKey: "payroll",
  },
  {
    code: "payroll.ach.generate",
    name: "Generate FCB ACH salary files",
    moduleKey: "payroll",
  },
  {
    code: "payroll.ach.download",
    name: "Download FCB ACH salary files",
    moduleKey: "payroll",
  },
  {
    code: "payroll.ach.regenerate",
    name: "Regenerate FCB ACH salary files",
    moduleKey: "payroll",
  },
  {
    code: "payroll.ach.configure",
    name: "Configure FCB ACH export settings",
    moduleKey: "payroll",
  },
  {
    code: "documents.view",
    name: "View documents",
    moduleKey: "documents",
  },
  {
    code: "administration.view",
    name: "View administration",
    moduleKey: "administration",
  },
  {
    code: "administration.manage",
    name: "Manage administration",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_organization",
    name: "Manage organizations",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_business_unit",
    name: "Manage business units",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_location",
    name: "Manage locations",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_reference_data",
    name: "Manage reference data",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_feature",
    name: "Manage feature controls",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_domain_setting",
    name: "Manage domain settings",
    moduleKey: "administration",
  },
  {
    code: "administration.manage_sequence",
    name: "Manage numbering sequences",
    moduleKey: "administration",
  },
  {
    code: "identity.user.view",
    name: "View users",
    moduleKey: "identity",
  },
  {
    code: "identity.user.create",
    name: "Create users",
    moduleKey: "identity",
  },
  {
    code: "identity.user.update",
    name: "Update users",
    moduleKey: "identity",
  },
  {
    code: "identity.user.suspend",
    name: "Suspend users",
    moduleKey: "identity",
  },
  {
    code: "identity.role.view",
    name: "View roles",
    moduleKey: "identity",
  },
  {
    code: "identity.role.manage",
    name: "Manage roles",
    moduleKey: "identity",
  },
  {
    code: "identity.permission.view",
    name: "View permissions",
    moduleKey: "identity",
  },
  {
    code: "audit.view",
    name: "View audit events",
    moduleKey: "audit",
  },
  // --- Role catalogue §2.4 action vocabulary (prepare / approve / submit /
  // export). Added by migration 20261201160000_role_catalogue_templates.
  {
    code: "payroll.pay_runs.prepare",
    name: "Prepare pay runs (preparer: payroll.manage no longer implies approval)",
    moduleKey: "payroll",
  },
  {
    code: "payroll.pay_runs.approve",
    name: "Approve pay runs (checker)",
    moduleKey: "payroll",
  },
  {
    code: "people.intake.submit",
    name: "Submit employee documents for HR review (cannot finalise or delete)",
    moduleKey: "people",
  },
  {
    code: "assets.intake.submit",
    name: "Submit asset intake for review (cannot finalise or delete)",
    moduleKey: "assets",
  },
  {
    code: "audit.export",
    name: "Export the audit trail",
    moduleKey: "audit",
  },
  // --- Communication (Phase F). Added by migration
  // 20261203090000_communication_inbox_announcements.
  {
    code: "announcements.manage",
    name: "Write announcements and see acknowledgement tracking",
    moduleKey: "announcements",
  },
  {
    code: "announcements.publish",
    name: "Publish, schedule and remind on announcements",
    moduleKey: "announcements",
  },
  // --- Help desk (Phase F step 4). Added by migration
  // 20261204090000_communication_help_desk.
  {
    code: "desk.hr.handle",
    name: "Handle HR help-desk requests",
    moduleKey: "desk",
  },
  {
    code: "desk.accounts.handle",
    name: "Handle Accounts help-desk requests",
    moduleKey: "desk",
  },
  {
    code: "desk.assets.handle",
    name: "Handle Assets help-desk requests",
    moduleKey: "desk",
  },
  {
    code: "desk.confidential",
    name: "Handle confidential HR requests (grievances, health) when assigned",
    moduleKey: "desk",
  },
  {
    code: "desk.settings",
    name: "Configure help-desk response targets, auto-close and confidential handlers",
    moduleKey: "desk",
  },
  // --- Direct messages (Phase F step 7). Added by migration
  // 20261204120000_direct_messages. Using messages only: there is no
  // permission that reads anyone else's conversations.
  {
    code: "messages.use",
    name: "Send and read your own direct messages (no access to anyone else's)",
    moduleKey: "messages",
  },
  // --- Disciplinary and grievance cases. Added by migration
  // 20261213090000_employee_cases. Confidential: HR Officer only, never
  // automatic for administrators.
  {
    code: "cases.manage",
    name: "Manage confidential disciplinary and grievance cases",
    moduleKey: "hr",
  },
  // --- Extended sick leave decisions and medical documents. Added by migration
  // 20270317090000_sick_case_decisions. HR Officer only, never automatic for
  // administrators.
  {
    code: "leave.medical.view",
    name: "Open medical documents and decide extended sick leave",
    moduleKey: "hr",
  },
  // --- Administrative Registry and official numbering. Added by migration
  // 20261227090000_registry_numbering; granted to SYSTEM_ADMINISTRATOR only.
  // Each organisation decides which roles issue and view references.
  { code: "registry.generate", name: "Generate official references and view your own", moduleKey: "registry" },
  { code: "registry.view_department", name: "View references from your own department", moduleKey: "registry" },
  { code: "registry.view", name: "View the organisation-wide register", moduleKey: "registry" },
  { code: "registry.view_confidential", name: "View confidential and restricted references", moduleKey: "registry" },
  { code: "registry.edit", name: "Edit particulars and add updates on references you can view", moduleKey: "registry" },
  { code: "registry.cancel", name: "Cancel or void issued references", moduleKey: "registry" },
  { code: "registry.export", name: "Export the register", moduleKey: "registry" },
  { code: "registry.manage", name: "Manage reference types, authorities, categories, imports and Registry settings", moduleKey: "registry" },
  { code: "registry.numbering.manage", name: "Manage official numbering sequences", moduleKey: "registry" },
  // Records & Governance R1 (migration 20270101090000_records_governance_r1).
  { code: "registry.register", name: "Register existing internal and external references", moduleKey: "registry" },
  { code: "registry.reserve", name: "Reserve references and generate several at once", moduleKey: "registry" },
  { code: "registry.correct", name: "Correct registered reference numbers and supersede issued references", moduleKey: "registry" },
  { code: "registry.delete", name: "Move references to the recycle bin and remove eligible mistakes", moduleKey: "registry" },
  { code: "registry.restore", name: "Restore references from the recycle bin", moduleKey: "registry" },
  { code: "registry.legal_hold", name: "Place and lift legal holds on references", moduleKey: "registry" },
  { code: "registry.import", name: "Import earlier registers", moduleKey: "registry" },
  { code: "registry.audit.view", name: "View the Registry audit history", moduleKey: "registry" },
] as const

/**
 * Registry permissions (migration 20261227090000_registry_numbering). Only
 * SYSTEM_ADMINISTRATOR receives them; no catalogue role is changed.
 */
export const registryPermissionCodes = [
  "registry.generate",
  "registry.view_department",
  "registry.view",
  "registry.view_confidential",
  "registry.edit",
  "registry.cancel",
  "registry.export",
  "registry.manage",
  "registry.numbering.manage",
  "registry.register",
  "registry.reserve",
  "registry.correct",
  "registry.delete",
  "registry.restore",
  "registry.legal_hold",
  "registry.import",
  "registry.audit.view",
] as const

/**
 * Grants added additively by migration 20261226090000_employment_configuration:
 * remuneration visibility (to every role that could already open contracts)
 * and the employment-configuration workspace.
 */
export const employmentConfigPermissionCodes = [
  "contracts.remuneration.view",
  "employment_config.view",
  "employment_config.manage",
  "employment_config.publish",
] as const

/** Announcement authoring grants (HR Officer, Administrator, Super Administrator). */
export const announcementPermissionCodes = [
  "announcements.manage",
  "announcements.publish",
] as const

/**
 * Help-desk grants per catalogue role (migration 20261204090000). Handling
 * a desk is separate from the role's other rights; desk.confidential is for
 * HR Officers only — never automatic for administrators (roadmap §2.2).
 */
export const deskPermissionCodes = [
  "desk.hr.handle",
  "desk.accounts.handle",
  "desk.assets.handle",
  "desk.confidential",
  "desk.settings",
] as const

/**
 * Direct messages: granted additively to EMPLOYEE (every staff login) by
 * 20261204120000_direct_messages; usable only while `messages.enabled` is on.
 */
export const messagesPermissionCodes = ["messages.use"] as const

/**
 * Disciplinary and grievance cases: granted additively to HR_OFFICER only by
 * 20261213090000_employee_cases. Never automatic for administrators.
 */
export const casePermissionCodes = ["cases.manage"] as const

/**
 * Medical documents on sick leave cases, and proposing pay decisions on
 * extended sick days: granted additively to HR_OFFICER only by
 * 20270317090000_sick_case_decisions. Never automatic for administrators.
 */
export const medicalPermissionCodes = ["leave.medical.view"] as const

/**
 * Who's Out visibility: see everyone's leave whatever the setting. Granted
 * additively to EXECUTIVE and SYSTEM_ADMINISTRATOR by 20270115090000_leave_view_all.
 */
export const leaveViewAllPermissionCodes = ["leave.view_all"] as const

/**
 * Birthdays and work anniversaries on the calendar and the Home Coming up
 * card. Separate from the directory so payroll, finance, audit and intake roles
 * can look people up without seeing personal dates. Granted additively by
 * 20270212090000_occasions_permission.
 */
/** Inventory & Consumables (20270303090000_inventory_foundation), added to templates holding assets.* (additively). */
export const inventoryPermissionCodes = [
  "inventory.view",
  "inventory.cost.view",
  "inventory.items.manage",
  "inventory.receive",
  "inventory.issue",
  "inventory.request",
  "inventory.transfer",
  "inventory.adjust",
  "inventory.stocktake",
  "inventory.stocktake.approve",
  "inventory.thresholds.manage",
  "inventory.delete",
  "inventory.export",
  "inventory.audit.view",
  "inventory.settings",
] as const;

/** Seeing stock: templates that can see the asset register. Asking for stock comes with EMPLOYEE, which every staff login holds. */
export const inventoryViewPermissionCodes = ["inventory.view"] as const;

export const occasionsPermissionCodes = ["people.occasions.view"] as const

/** Templates that see birthdays and anniversaries. */
export const occasionsRoleCodes = [
  "HR_CLERK",
  "HR_LEAVE_OFFICER",
  "HR_ADMINISTRATOR",
  "HR_PAYROLL_ADMINISTRATOR",
  "SUPERVISOR",
  "DEPARTMENT_MANAGER",
  "HR_OFFICER",
  "EXECUTIVE",
  "ADMINISTRATOR",
  "SUPER_ADMINISTRATOR",
] as const

export const selfServicePermissionCodes = [
  "notification.view_own",
  "people.profile.view_own",
  "leave.request",
] as const

export type RoleTemplate = {
  code: string
  name: string
  description: string
  permissionCodes: readonly string[]
  /**
   * Pre-§2.4 template, kept so existing assignments keep working. Its grants
   * are frozen (the seed and migrations never add to or remove from them);
   * retire it from Administration → Users & roles → Role migration.
   */
  legacy?: true
  /**
   * Merged or no longer offered since the 10-role tidy-up
   * (20270328090000_simple_roles). The row stays for history; new installs
   * get it switched off.
   */
  retired?: true
}

export const roleTemplates: RoleTemplate[] = [
  {
    code: "EMPLOYEE",
    name: "Employee",
    description:
      "Self-service: own profile, own leave requests, own payslip via /me. No org-wide HR or payroll directories.",
    permissionCodes: [...selfServicePermissionCodes, ...messagesPermissionCodes, "inventory.request"],
  },
  {
    code: "LEAVE_APPROVER",
    legacy: true,
    name: "Leave Approver",
    description:
      "Approve leave for direct reports (reporting-officer path). Often assigned via position systemRoleCode.",
    permissionCodes: [...selfServicePermissionCodes, "leave.approve"],
  },
  {
    code: "HR_CLERK",
    legacy: true,
    name: "HR Clerk",
    description:
      "Create and edit people and contracts. Cannot approve leave or manage leave configuration.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "people.manage",
      "contracts.view",
      "contracts.remuneration.view",
      "contracts.manage",
      "employment_config.view",
      "documents.view",
      "assets.view",
      "assets.manage",
      ...inventoryPermissionCodes,
    ],
  },
  {
    code: "HR_LEAVE_OFFICER",
    legacy: true,
    name: "HR Leave Officer",
    description:
      "Leave configuration, HR leave confirmation, and leave approvals. Does not manage people records.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "leave.approve",
      "leave.manage",
    ],
  },
  {
    code: "HR_ADMINISTRATOR",
    legacy: true,
    name: "HR Administrator",
    description:
      "Full HR: people, leave, contracts, and structure. Does not include the payroll module.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "people.manage",
      "leave.approve",
      "leave.manage",
      "contracts.view",
      "contracts.remuneration.view",
      "contracts.manage",
      "employment_config.view",
      "reports.view",
      "documents.view",
      "assets.view",
      "assets.manage",
      ...inventoryPermissionCodes,
    ],
  },
  {
    code: "PAYROLL_CLERK",
    legacy: true,
    name: "Payroll Clerk",
    description:
      "View payroll and edit employee payroll profiles / readiness. Cannot post pay runs or change statutory settings.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "payroll.view",
      "payroll.setup",
      "payroll.tax_profile.view",
      "payroll.tax_profile.manage",
      "payroll.prior_employment.manage",
      "payroll.statutory_override.request",
      "payroll.employee_year.view",
      "payroll.tax_projection.view",
      "payroll.tax_projection.preview",
      "payroll.bank_accounts.view",
      "payroll.bank_accounts.create",
      "payroll.bank_accounts.update",
      "payroll.allocations.manage",
      "payroll.payment_instructions.import",
      "payroll.payment_batches.prepare",
    ],
  },
  {
    code: "PAYROLL_OFFICER",
    legacy: true,
    name: "Payroll Officer",
    description:
      "Full payroll operations: profiles, statutory settings, pay runs, and posting. No full HR people admin.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "payroll.view",
      "payroll.setup",
      "payroll.manage",
      "payroll.tax_profile.view",
      "payroll.tax_profile.manage",
      "payroll.prior_employment.manage",
      "payroll.prior_employment.verify",
      "payroll.statutory_override.request",
      "payroll.statutory_override.approve",
      "payroll.employee_year.view",
      "payroll.tax_projection.view",
      "payroll.tax_projection.preview",
      "payroll.tax_projection.approve",
      "payroll.tax_projection.apply",
      "payroll.tax_adjustments.create",
      "payroll.tax_adjustments.approve",
      "payroll.tax_treatment.override",
      "payroll.bank_accounts.view",
      "payroll.bank_accounts.view_sensitive",
      "payroll.bank_accounts.create",
      "payroll.bank_accounts.update",
      "payroll.bank_accounts.verify",
      "payroll.bank_accounts.disable",
      "payroll.allocations.manage",
      "payroll.financial_institutions.manage",
      "payroll.bank_export_profiles.manage",
      "payroll.payment_returns.manage",
      "payroll.payment_instructions.import",
      "payroll.payment_batches.prepare",
      "payroll.payment_batches.approve",
      "payroll.payment_batches.export",
      "payroll.ach.view",
      "payroll.ach.generate",
      "payroll.ach.download",
      "payroll.ach.regenerate",
      "payroll.ach.configure",
    ],
  },
  {
    code: "BANK_EXPORT_OFFICER",
    legacy: true,
    name: "Bank Export Officer",
    description:
      "Export approved payroll bank payment batches and view masked payment readiness. Cannot approve batches they prepare (maker-checker).",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "payroll.view",
      "payroll.bank_accounts.view",
      "payroll.bank_accounts.view_sensitive",
      "payroll.payment_batches.export",
      "payroll.ach.view",
      "payroll.ach.generate",
      "payroll.ach.download",
      "payroll.ach.regenerate",
    ],
  },
  {
    code: "HR_PAYROLL_ADMINISTRATOR",
    legacy: true,
    name: "HR & Payroll Administrator",
    description:
      "Combined HR Administrator and Payroll Officer access.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "people.manage",
      "leave.approve",
      "leave.manage",
      "contracts.view",
      "contracts.remuneration.view",
      "contracts.manage",
      "employment_config.view",
      "reports.view",
      "documents.view",
      "payroll.view",
      "payroll.setup",
      "payroll.manage",
      "payroll.tax_profile.view",
      "payroll.tax_profile.manage",
      "payroll.prior_employment.manage",
      "payroll.prior_employment.verify",
      "payroll.statutory_override.request",
      "payroll.statutory_override.approve",
      "payroll.employee_year.view",
      "payroll.tax_projection.view",
      "payroll.tax_projection.preview",
      "payroll.tax_projection.approve",
      "payroll.tax_projection.apply",
      "payroll.tax_adjustments.create",
      "payroll.tax_adjustments.approve",
      "payroll.tax_treatment.override",
      "payroll.bank_accounts.view",
      "payroll.bank_accounts.view_sensitive",
      "payroll.bank_accounts.create",
      "payroll.bank_accounts.update",
      "payroll.bank_accounts.verify",
      "payroll.bank_accounts.disable",
      "payroll.allocations.manage",
      "payroll.financial_institutions.manage",
      "payroll.bank_export_profiles.manage",
      "payroll.payment_returns.manage",
      "payroll.payment_instructions.import",
      "payroll.payment_batches.prepare",
      "payroll.payment_batches.approve",
      "payroll.payment_batches.export",
      "payroll.ach.view",
      "payroll.ach.generate",
      "payroll.ach.download",
      "payroll.ach.regenerate",
      "payroll.ach.configure",
    ],
  },
]

/**
 * Role catalogue §2.4 (owner decision 1 Dec 2026). New role rows beside the
 * legacy templates above; EMPLOYEE is reused. Scope (self / team /
 * department / organisation) comes from the reporting hierarchy, not from
 * separate roles. Approval rights for payroll sit with FINANCE_MANAGER only:
 * PAYROLL_ACCOUNTS_OFFICER holds `payroll.pay_runs.prepare`, which stops
 * `payroll.manage` from implying approval (see canApprovePayroll).
 */

const payrollReadCodes = [
  "payroll.view",
  "payroll.employee_year.view",
  "payroll.tax_profile.view",
  "payroll.tax_projection.view",
  "payroll.bank_accounts.view",
  "payroll.ach.view",
] as const

/** Approvals that belong to the finance manager, never the preparer. */
export const payrollApprovalCodes = [
  "payroll.pay_runs.approve",
  "payroll.payment_batches.approve",
  "payroll.statutory_override.approve",
  "payroll.tax_adjustments.approve",
] as const

export const catalogueRoleTemplates: RoleTemplate[] = [
  {
    code: "SUPERVISOR",
    // Covers Manager / Department Head too (20270328090000_simple_roles).
    name: "Manager",
    description:
      "Leads a team or department: approves leave for the people who report to them, and sees the staff directory. No pay or confidential HR data.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "leave.approve",
    ],
  },
  {
    code: "DEPARTMENT_MANAGER",
    retired: true,
    name: "Manager / Department Head",
    description:
      "Their department(s): approvals, probation reviews and headcount. No pay data by default.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "leave.approve",
    ],
  },
  {
    code: "HR_OFFICER",
    name: "HR Officer",
    description:
      "Employee records, contracts, leave oversight, onboarding and offboarding. Replaces HR Administrator and HR Leave Officer; asset management moved to Asset Officer.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "people.manage",
      "people.intake.submit",
      "leave.approve",
      "leave.manage",
      "contracts.view",
      "contracts.remuneration.view",
      "contracts.manage",
      "employment_config.view",
      "reports.view",
      "documents.view",
      "assets.view",
      ...inventoryViewPermissionCodes,
      ...announcementPermissionCodes,
      "desk.hr.handle",
      "desk.confidential",
      ...casePermissionCodes,
      ...medicalPermissionCodes,
    ],
  },
  {
    code: "INTAKE_CLERK",
    retired: true,
    name: "Intake Clerk",
    description:
      "Submits employee documents and asset intake for review. Cannot finalise, waive or delete, and has no payroll access.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "people.intake.submit",
      "documents.view",
      "assets.view",
      ...inventoryViewPermissionCodes,
      "assets.intake.submit",
    ],
  },
  {
    code: "PAYROLL_ACCOUNTS_OFFICER",
    name: "Payroll / Accounts Officer",
    description:
      "Prepares pay runs, statutory settings, bank details, payment batches and ACH files. Cannot approve pay runs, payment batches, statutory overrides or tax adjustments (Finance Manager approves).",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "payroll.view",
      "payroll.setup",
      "payroll.manage",
      "payroll.pay_runs.prepare",
      "payroll.tax_profile.view",
      "payroll.tax_profile.manage",
      "payroll.prior_employment.manage",
      "payroll.prior_employment.verify",
      "payroll.statutory_override.request",
      "payroll.employee_year.view",
      "payroll.tax_projection.view",
      "payroll.tax_projection.preview",
      "payroll.tax_projection.approve",
      "payroll.tax_projection.apply",
      "payroll.tax_adjustments.create",
      "payroll.tax_treatment.override",
      "payroll.bank_accounts.view",
      "payroll.bank_accounts.view_sensitive",
      "payroll.bank_accounts.create",
      "payroll.bank_accounts.update",
      "payroll.bank_accounts.verify",
      "payroll.bank_accounts.disable",
      "payroll.allocations.manage",
      "payroll.financial_institutions.manage",
      "payroll.bank_export_profiles.manage",
      "payroll.payment_returns.manage",
      "payroll.payment_instructions.import",
      "payroll.payment_batches.prepare",
      "payroll.payment_batches.export",
      "payroll.ach.view",
      "payroll.ach.generate",
      "payroll.ach.download",
      "payroll.ach.regenerate",
      "payroll.ach.configure",
      "desk.accounts.handle",
    ],
  },
  {
    code: "FINANCE_MANAGER",
    name: "Finance Manager",
    description:
      "Approves pay runs, payment (ACH) batches, statutory overrides and tax adjustments; views all payroll. Cannot prepare what they approve.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...payrollReadCodes,
      ...payrollApprovalCodes,
      "reports.view",
    ],
  },
  {
    code: "EXECUTIVE",
    name: "Executive",
    description:
      "Aggregate dashboards and reports. No raw sensitive records.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "reports.view",
      ...leaveViewAllPermissionCodes,
    ],
  },
  {
    code: "ASSET_OFFICER",
    name: "Asset Officer",
    description:
      "Asset register, intake approval, assignments, returns, verification and disposal. Sees holders' names and positions on Assets only, never personal records.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      // No people.directory.view: asset work uses the Assets holder page
      // (owner decision, 2 Dec 2026).
      "assets.view",
      "assets.manage",
      ...inventoryPermissionCodes,
      "assets.intake.submit",
      "documents.view",
      "desk.assets.handle",
    ],
  },
  {
    code: "AUDITOR",
    name: "Auditor",
    description:
      "Read-only across permitted records and the audit trail. Export only if separately granted (audit.export).",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "contracts.view",
      "contracts.remuneration.view",
      "documents.view",
      "assets.view",
      ...inventoryViewPermissionCodes,
      ...payrollReadCodes,
      "administration.view",
      "identity.user.view",
      "identity.role.view",
      "identity.permission.view",
      "audit.view",
    ],
  },
  {
    code: "ADMINISTRATOR",
    name: "Administrator",
    description:
      "Organisation configuration, users and roles, settings. No payroll access and no approval bypass.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "administration.view",
      "administration.manage",
      "administration.manage_organization",
      "administration.manage_business_unit",
      "administration.manage_location",
      "administration.manage_reference_data",
      "administration.manage_feature",
      "administration.manage_domain_setting",
      "administration.manage_sequence",
      "identity.user.view",
      "identity.user.create",
      "identity.user.update",
      "identity.user.suspend",
      "identity.role.view",
      "identity.role.manage",
      "identity.permission.view",
      "audit.view",
      "audit.export",
      ...announcementPermissionCodes,
      "desk.settings",
    ],
  },
  {
    code: "SUPER_ADMINISTRATOR",
    retired: true,
    name: "Super Administrator",
    description:
      "Platform level: tenants, backups, emergency access. Assigned only by a super administrator (or first-time bootstrap by a system administrator); heavily audited; MFA mandatory.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      ...occasionsPermissionCodes,
      "administration.view",
      "administration.manage",
      "administration.manage_organization",
      "administration.manage_business_unit",
      "administration.manage_location",
      "administration.manage_reference_data",
      "administration.manage_feature",
      "administration.manage_domain_setting",
      "administration.manage_sequence",
      "identity.user.view",
      "identity.user.create",
      "identity.user.update",
      "identity.user.suspend",
      "identity.role.view",
      "identity.role.manage",
      "identity.permission.view",
      "audit.view",
      "audit.export",
      ...announcementPermissionCodes,
      "desk.settings",
    ],
  },
]

/** Catalogue roles on offer today (retired ones left out). */
export const catalogueRoleCodes = catalogueRoleTemplates
  .filter((template) => !template.retired)
  .map((template) => template.code)

/** Catalogue roles merged into another role or no longer offered. */
export const retiredCatalogueRoleCodes = catalogueRoleTemplates
  .filter((template) => template.retired)
  .map((template) => template.code)

export const legacyRoleCodes = roleTemplates
  .filter((template) => template.legacy)
  .map((template) => template.code)

/** Every template the seed creates (legacy + catalogue). */
export const allRoleTemplates: RoleTemplate[] = [
  ...roleTemplates,
  ...catalogueRoleTemplates,
]
