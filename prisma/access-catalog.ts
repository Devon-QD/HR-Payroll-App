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
}

export const roleTemplates: RoleTemplate[] = [
  {
    code: "EMPLOYEE",
    name: "Employee",
    description:
      "Self-service: own profile, own leave requests, own payslip via /me. No org-wide HR or payroll directories.",
    permissionCodes: selfServicePermissionCodes,
  },
  {
    code: "LEAVE_APPROVER",
    name: "Leave Approver",
    description:
      "Approve leave for direct reports (reporting-officer path). Often assigned via position systemRoleCode.",
    permissionCodes: [...selfServicePermissionCodes, "leave.approve"],
  },
  {
    code: "HR_CLERK",
    name: "HR Clerk",
    description:
      "Create and edit people and contracts. Cannot approve leave or manage leave configuration.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "people.manage",
      "contracts.view",
      "contracts.manage",
      "documents.view",
      "assets.view",
      "assets.manage",
    ],
  },
  {
    code: "HR_LEAVE_OFFICER",
    name: "HR Leave Officer",
    description:
      "Leave configuration, HR leave confirmation, and leave approvals. Does not manage people records.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "leave.approve",
      "leave.manage",
    ],
  },
  {
    code: "HR_ADMINISTRATOR",
    name: "HR Administrator",
    description:
      "Full HR: people, leave, contracts, and structure. Does not include the payroll module.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "people.manage",
      "leave.approve",
      "leave.manage",
      "contracts.view",
      "contracts.manage",
      "reports.view",
      "documents.view",
      "assets.view",
      "assets.manage",
    ],
  },
  {
    code: "PAYROLL_CLERK",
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
    name: "HR & Payroll Administrator",
    description:
      "Combined HR Administrator and Payroll Officer access.",
    permissionCodes: [
      ...selfServicePermissionCodes,
      "people.directory.view",
      "people.manage",
      "leave.approve",
      "leave.manage",
      "contracts.view",
      "contracts.manage",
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
