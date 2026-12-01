-- Remove the silent SYSTEM_ADMINISTRATOR bypass (Phase C, R-05) without
-- locking administrators out: capability checks now read RolePermission
-- grants only, so make sure every system-administrator role holds an explicit
-- grant for every active permission — exactly the access the bypass gave.
--
-- INSERT-ONLY. Existing permissions, roles and grants are never updated or
-- deleted (ON CONFLICT DO NOTHING). Other roles, including
-- SYSTEM_ADMINISTRATOR_CUSTOM, are untouched. `npm run seed:access` performs
-- the same grants; this migration covers databases where it was not re-run.

-- 1. Catalog permissions missing from this database (seed catalog,
--    prisma/access-catalog.ts). Existing rows keep their current values.
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('notification.view_own', 'View own notifications', 'notifications'),
  ('people.profile.view_own', 'View own employee profile', 'people'),
  ('people.directory.view', 'View employee directory', 'people'),
  ('people.manage', 'Manage people records', 'people'),
  ('leave.request', 'Request and manage own leave', 'leave'),
  ('leave.approve', 'Approve leave requests', 'leave'),
  ('leave.manage', 'Manage leave configuration and HR leave confirmation', 'leave'),
  ('contracts.view', 'View contracts', 'contracts'),
  ('contracts.manage', 'Manage contracts', 'contracts'),
  ('assets.view', 'View asset register', 'assets'),
  ('assets.manage', 'Manage assets and assignments', 'assets'),
  ('reports.view', 'View reports', 'reports'),
  ('payroll.view', 'View payroll', 'payroll'),
  ('payroll.setup', 'Edit employee payroll profiles and readiness setup', 'payroll'),
  ('payroll.manage', 'Manage pay runs, posting, and statutory payroll settings', 'payroll'),
  ('payroll.tax_profile.view', 'View employee tax profiles and TD1', 'payroll'),
  ('payroll.tax_profile.manage', 'Edit employee tax profiles and TD1', 'payroll'),
  ('payroll.prior_employment.manage', 'Enter prior-employer YTD records', 'payroll'),
  ('payroll.prior_employment.verify', 'Verify prior-employer YTD records', 'payroll'),
  ('payroll.statutory_override.request', 'Request period statutory amount overrides', 'payroll'),
  ('payroll.statutory_override.approve', 'Approve period statutory amount overrides', 'payroll'),
  ('payroll.employee_year.view', 'View employee payroll tax-year ledger', 'payroll'),
  ('payroll.tax_projection.view', 'View employee annual PAYE projection', 'payroll'),
  ('payroll.tax_projection.preview', 'Preview employee annual PAYE projection', 'payroll'),
  ('payroll.tax_projection.approve', 'Approve employee annual PAYE projection', 'payroll'),
  ('payroll.tax_projection.apply', 'Apply approved PAYE projection to payroll', 'payroll'),
  ('payroll.tax_adjustments.create', 'Create employee tax-year adjustments', 'payroll'),
  ('payroll.tax_adjustments.approve', 'Approve employee tax-year adjustments', 'payroll'),
  ('payroll.tax_treatment.override', 'Override employee earning tax treatment', 'payroll'),
  ('payroll.bank_accounts.view', 'View employee bank accounts (masked)', 'payroll'),
  ('payroll.bank_accounts.view_sensitive', 'View full employee bank account numbers', 'payroll'),
  ('payroll.bank_accounts.create', 'Create employee bank accounts', 'payroll'),
  ('payroll.bank_accounts.update', 'Update employee bank accounts', 'payroll'),
  ('payroll.bank_accounts.verify', 'Verify employee bank accounts', 'payroll'),
  ('payroll.bank_accounts.disable', 'Disable employee bank accounts', 'payroll'),
  ('payroll.allocations.manage', 'Manage employee payroll deposit allocations', 'payroll'),
  ('payroll.financial_institutions.manage', 'Manage financial institution directory', 'payroll'),
  ('payroll.bank_export_profiles.manage', 'Manage bank export profiles (activate / safe fields)', 'payroll'),
  ('payroll.payment_returns.manage', 'Mark payment returns/rejects and resolve failed disbursements', 'payroll'),
  ('payroll.payment_instructions.import', 'Import employee payment instructions (bulk)', 'payroll'),
  ('payroll.payment_batches.prepare', 'Prepare and validate bank payment batches', 'payroll'),
  ('payroll.payment_batches.approve', 'Approve bank payment batches (checker)', 'payroll'),
  ('payroll.payment_batches.export', 'Export approved bank payment batches', 'payroll'),
  ('payroll.ach.view', 'View FCB ACH export preview and status', 'payroll'),
  ('payroll.ach.generate', 'Generate FCB ACH salary files', 'payroll'),
  ('payroll.ach.download', 'Download FCB ACH salary files', 'payroll'),
  ('payroll.ach.regenerate', 'Regenerate FCB ACH salary files', 'payroll'),
  ('payroll.ach.configure', 'Configure FCB ACH export settings', 'payroll'),
  ('documents.view', 'View documents', 'documents'),
  ('administration.view', 'View administration', 'administration'),
  ('administration.manage', 'Manage administration', 'administration'),
  ('administration.manage_organization', 'Manage organizations', 'administration'),
  ('administration.manage_business_unit', 'Manage business units', 'administration'),
  ('administration.manage_location', 'Manage locations', 'administration'),
  ('administration.manage_reference_data', 'Manage reference data', 'administration'),
  ('administration.manage_feature', 'Manage feature controls', 'administration'),
  ('administration.manage_domain_setting', 'Manage domain settings', 'administration'),
  ('administration.manage_sequence', 'Manage numbering sequences', 'administration'),
  ('identity.user.view', 'View users', 'identity'),
  ('identity.user.create', 'Create users', 'identity'),
  ('identity.user.update', 'Update users', 'identity'),
  ('identity.user.suspend', 'Suspend users', 'identity'),
  ('identity.role.view', 'View roles', 'identity'),
  ('identity.role.manage', 'Manage roles', 'identity'),
  ('identity.permission.view', 'View permissions', 'identity'),
  ('audit.view', 'View audit events', 'audit')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 2. Every active permission granted to every SYSTEM_ADMINISTRATOR role.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
CROSS JOIN "core"."permissions" p
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
  AND p."isActive" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
