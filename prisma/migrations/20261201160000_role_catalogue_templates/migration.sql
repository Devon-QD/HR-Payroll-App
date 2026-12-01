-- Role catalogue §2.4 (owner decision 1 Dec 2026): action-vocabulary
-- permissions and the new role templates, created BESIDE the legacy roles.
--
-- INSERT-ONLY, under the no-overwrite rule:
--   * existing permissions, roles, grants and user_roles are never updated or
--     deleted (ON CONFLICT DO NOTHING / WHERE NOT EXISTS);
--   * legacy roles (EMPLOYEE, LEAVE_APPROVER, HR_*, PAYROLL_*, BANK_EXPORT_*,
--     SYSTEM_ADMINISTRATOR) and the hand-made SYSTEM_ADMINISTRATOR_CUSTOM keep
--     their rows and grants exactly as they are;
--   * new roles get deterministic ids ('role_' || md5(org || ':' || code)),
--     and grants are only added to rows with those ids — so a pre-existing
--     role that happens to share a code is never given new grants.
-- Nobody is assigned a new role here: assignments are added only from
-- Administration → Users & roles → Role migration, after approval.
-- Generated from prisma/access-catalog.ts (catalogueRoleTemplates);
-- role-catalogue-migration-sql.test.ts checks the two stay in step.

-- 1. New action-vocabulary permissions.
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('payroll.pay_runs.prepare', 'Prepare pay runs (preparer: payroll.manage no longer implies approval)', 'payroll'),
  ('payroll.pay_runs.approve', 'Approve pay runs (checker)', 'payroll'),
  ('people.intake.submit', 'Submit employee documents for HR review (cannot finalise or delete)', 'people'),
  ('assets.intake.submit', 'Submit asset intake for review (cannot finalise or delete)', 'assets'),
  ('audit.export', 'Export the audit trail', 'audit')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 2. New role templates, one per organisation that already has the seeded
--    EMPLOYEE role (fresh databases get them from `npm run seed:access`).
INSERT INTO "core"."roles" ("id", "organizationId", "code", "name", "description", "isSystem", "isActive", "createdAt", "updatedAt")
SELECT 'role_' || substr(md5(o."organizationId" || ':' || v.code), 1, 24), o."organizationId", v.code, v.name, v.description, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "organizationId" FROM "core"."roles" WHERE "code" = 'EMPLOYEE' AND "organizationId" IS NOT NULL) o
CROSS JOIN (VALUES
  ('SUPERVISOR', 'Supervisor / Team Lead', 'Direct reports: approvals assigned to them and team availability. No pay or confidential HR data.'),
  ('DEPARTMENT_MANAGER', 'Manager / Department Head', 'Their department(s): approvals, probation reviews and headcount. No pay data by default.'),
  ('HR_OFFICER', 'HR Officer', 'Employee records, contracts, leave oversight, onboarding and offboarding. Replaces HR Administrator and HR Leave Officer; asset management moved to Asset Officer.'),
  ('INTAKE_CLERK', 'Intake Clerk', 'Submits employee documents and asset intake for review. Cannot finalise, waive or delete, and has no payroll access.'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'Payroll / Accounts Officer', 'Prepares pay runs, statutory settings, bank details, payment batches and ACH files. Cannot approve pay runs, payment batches, statutory overrides or tax adjustments (Finance Manager approves).'),
  ('FINANCE_MANAGER', 'Finance Manager', 'Approves pay runs, payment (ACH) batches, statutory overrides and tax adjustments; views all payroll. Cannot prepare what they approve.'),
  ('EXECUTIVE', 'Executive', 'Aggregate dashboards and reports. No raw sensitive records.'),
  ('ASSET_OFFICER', 'Asset Officer', 'Asset register, intake approval, assignments, returns, verification and disposal.'),
  ('AUDITOR', 'Auditor', 'Read-only across permitted records and the audit trail. Export only if separately granted (audit.export).'),
  ('ADMINISTRATOR', 'Administrator', 'Organisation configuration, users and roles, settings. No payroll access and no approval bypass.'),
  ('SUPER_ADMINISTRATOR', 'Super Administrator', 'Platform level: tenants, backups, emergency access. Assigned only by a super administrator (or first-time bootstrap by a system administrator); heavily audited; MFA mandatory.')
) AS v(code, name, description)
WHERE NOT EXISTS (
  SELECT 1 FROM "core"."roles" r
  WHERE r."organizationId" = o."organizationId" AND r."code" = v.code
)
ON CONFLICT DO NOTHING;

-- 3. Grants for the new roles only (matched by deterministic id).
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('SUPERVISOR', 'notification.view_own'),
  ('SUPERVISOR', 'people.profile.view_own'),
  ('SUPERVISOR', 'leave.request'),
  ('SUPERVISOR', 'leave.approve'),
  ('DEPARTMENT_MANAGER', 'notification.view_own'),
  ('DEPARTMENT_MANAGER', 'people.profile.view_own'),
  ('DEPARTMENT_MANAGER', 'leave.request'),
  ('DEPARTMENT_MANAGER', 'people.directory.view'),
  ('DEPARTMENT_MANAGER', 'leave.approve'),
  ('HR_OFFICER', 'notification.view_own'),
  ('HR_OFFICER', 'people.profile.view_own'),
  ('HR_OFFICER', 'leave.request'),
  ('HR_OFFICER', 'people.directory.view'),
  ('HR_OFFICER', 'people.manage'),
  ('HR_OFFICER', 'people.intake.submit'),
  ('HR_OFFICER', 'leave.approve'),
  ('HR_OFFICER', 'leave.manage'),
  ('HR_OFFICER', 'contracts.view'),
  ('HR_OFFICER', 'contracts.manage'),
  ('HR_OFFICER', 'reports.view'),
  ('HR_OFFICER', 'documents.view'),
  ('HR_OFFICER', 'assets.view'),
  ('INTAKE_CLERK', 'notification.view_own'),
  ('INTAKE_CLERK', 'people.profile.view_own'),
  ('INTAKE_CLERK', 'leave.request'),
  ('INTAKE_CLERK', 'people.directory.view'),
  ('INTAKE_CLERK', 'people.intake.submit'),
  ('INTAKE_CLERK', 'documents.view'),
  ('INTAKE_CLERK', 'assets.view'),
  ('INTAKE_CLERK', 'assets.intake.submit'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'notification.view_own'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'people.profile.view_own'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'leave.request'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'people.directory.view'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.view'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.setup'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.manage'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.pay_runs.prepare'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.tax_profile.view'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.tax_profile.manage'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.prior_employment.manage'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.prior_employment.verify'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.statutory_override.request'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.employee_year.view'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.tax_projection.view'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.tax_projection.preview'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.tax_projection.approve'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.tax_projection.apply'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.tax_adjustments.create'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.tax_treatment.override'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.bank_accounts.view'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.bank_accounts.view_sensitive'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.bank_accounts.create'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.bank_accounts.update'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.bank_accounts.verify'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.bank_accounts.disable'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.allocations.manage'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.financial_institutions.manage'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.bank_export_profiles.manage'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.payment_returns.manage'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.payment_instructions.import'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.payment_batches.prepare'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.payment_batches.export'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.ach.view'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.ach.generate'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.ach.download'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.ach.regenerate'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'payroll.ach.configure'),
  ('FINANCE_MANAGER', 'notification.view_own'),
  ('FINANCE_MANAGER', 'people.profile.view_own'),
  ('FINANCE_MANAGER', 'leave.request'),
  ('FINANCE_MANAGER', 'people.directory.view'),
  ('FINANCE_MANAGER', 'payroll.view'),
  ('FINANCE_MANAGER', 'payroll.employee_year.view'),
  ('FINANCE_MANAGER', 'payroll.tax_profile.view'),
  ('FINANCE_MANAGER', 'payroll.tax_projection.view'),
  ('FINANCE_MANAGER', 'payroll.bank_accounts.view'),
  ('FINANCE_MANAGER', 'payroll.ach.view'),
  ('FINANCE_MANAGER', 'payroll.pay_runs.approve'),
  ('FINANCE_MANAGER', 'payroll.payment_batches.approve'),
  ('FINANCE_MANAGER', 'payroll.statutory_override.approve'),
  ('FINANCE_MANAGER', 'payroll.tax_adjustments.approve'),
  ('FINANCE_MANAGER', 'reports.view'),
  ('EXECUTIVE', 'notification.view_own'),
  ('EXECUTIVE', 'people.profile.view_own'),
  ('EXECUTIVE', 'leave.request'),
  ('EXECUTIVE', 'people.directory.view'),
  ('EXECUTIVE', 'reports.view'),
  ('ASSET_OFFICER', 'notification.view_own'),
  ('ASSET_OFFICER', 'people.profile.view_own'),
  ('ASSET_OFFICER', 'leave.request'),
  ('ASSET_OFFICER', 'people.directory.view'),
  ('ASSET_OFFICER', 'assets.view'),
  ('ASSET_OFFICER', 'assets.manage'),
  ('ASSET_OFFICER', 'assets.intake.submit'),
  ('ASSET_OFFICER', 'documents.view'),
  ('AUDITOR', 'notification.view_own'),
  ('AUDITOR', 'people.profile.view_own'),
  ('AUDITOR', 'leave.request'),
  ('AUDITOR', 'people.directory.view'),
  ('AUDITOR', 'contracts.view'),
  ('AUDITOR', 'documents.view'),
  ('AUDITOR', 'assets.view'),
  ('AUDITOR', 'payroll.view'),
  ('AUDITOR', 'payroll.employee_year.view'),
  ('AUDITOR', 'payroll.tax_profile.view'),
  ('AUDITOR', 'payroll.tax_projection.view'),
  ('AUDITOR', 'payroll.bank_accounts.view'),
  ('AUDITOR', 'payroll.ach.view'),
  ('AUDITOR', 'administration.view'),
  ('AUDITOR', 'identity.user.view'),
  ('AUDITOR', 'identity.role.view'),
  ('AUDITOR', 'identity.permission.view'),
  ('AUDITOR', 'audit.view'),
  ('ADMINISTRATOR', 'notification.view_own'),
  ('ADMINISTRATOR', 'people.profile.view_own'),
  ('ADMINISTRATOR', 'leave.request'),
  ('ADMINISTRATOR', 'people.directory.view'),
  ('ADMINISTRATOR', 'administration.view'),
  ('ADMINISTRATOR', 'administration.manage'),
  ('ADMINISTRATOR', 'administration.manage_organization'),
  ('ADMINISTRATOR', 'administration.manage_business_unit'),
  ('ADMINISTRATOR', 'administration.manage_location'),
  ('ADMINISTRATOR', 'administration.manage_reference_data'),
  ('ADMINISTRATOR', 'administration.manage_feature'),
  ('ADMINISTRATOR', 'administration.manage_domain_setting'),
  ('ADMINISTRATOR', 'administration.manage_sequence'),
  ('ADMINISTRATOR', 'identity.user.view'),
  ('ADMINISTRATOR', 'identity.user.create'),
  ('ADMINISTRATOR', 'identity.user.update'),
  ('ADMINISTRATOR', 'identity.user.suspend'),
  ('ADMINISTRATOR', 'identity.role.view'),
  ('ADMINISTRATOR', 'identity.role.manage'),
  ('ADMINISTRATOR', 'identity.permission.view'),
  ('ADMINISTRATOR', 'audit.view'),
  ('ADMINISTRATOR', 'audit.export'),
  ('SUPER_ADMINISTRATOR', 'notification.view_own'),
  ('SUPER_ADMINISTRATOR', 'people.profile.view_own'),
  ('SUPER_ADMINISTRATOR', 'leave.request'),
  ('SUPER_ADMINISTRATOR', 'people.directory.view'),
  ('SUPER_ADMINISTRATOR', 'administration.view'),
  ('SUPER_ADMINISTRATOR', 'administration.manage'),
  ('SUPER_ADMINISTRATOR', 'administration.manage_organization'),
  ('SUPER_ADMINISTRATOR', 'administration.manage_business_unit'),
  ('SUPER_ADMINISTRATOR', 'administration.manage_location'),
  ('SUPER_ADMINISTRATOR', 'administration.manage_reference_data'),
  ('SUPER_ADMINISTRATOR', 'administration.manage_feature'),
  ('SUPER_ADMINISTRATOR', 'administration.manage_domain_setting'),
  ('SUPER_ADMINISTRATOR', 'administration.manage_sequence'),
  ('SUPER_ADMINISTRATOR', 'identity.user.view'),
  ('SUPER_ADMINISTRATOR', 'identity.user.create'),
  ('SUPER_ADMINISTRATOR', 'identity.user.update'),
  ('SUPER_ADMINISTRATOR', 'identity.user.suspend'),
  ('SUPER_ADMINISTRATOR', 'identity.role.view'),
  ('SUPER_ADMINISTRATOR', 'identity.role.manage'),
  ('SUPER_ADMINISTRATOR', 'identity.permission.view'),
  ('SUPER_ADMINISTRATOR', 'audit.view'),
  ('SUPER_ADMINISTRATOR', 'audit.export')
) AS g(role_code, permission_code)
JOIN "core"."roles" r
  ON r."code" = g.role_code
 AND r."id" = 'role_' || substr(md5(r."organizationId" || ':' || r."code"), 1, 24)
JOIN "core"."permissions" p
  ON p."code" = g.permission_code AND p."isActive" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- 4. SYSTEM_ADMINISTRATOR keeps an explicit grant for every permission
--    (no runtime bypass; see 20261201130000). Adding the new codes changes
--    nothing it could do before: it already prepared, approved and exported.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" IN ('payroll.pay_runs.prepare', 'payroll.pay_runs.approve', 'people.intake.submit', 'assets.intake.submit', 'audit.export')
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
  AND p."isActive" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
