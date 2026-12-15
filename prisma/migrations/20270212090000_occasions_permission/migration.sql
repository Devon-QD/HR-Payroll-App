-- Birthdays and work anniversaries (owner decision 15 Dec 2026): one new
-- permission, people.occasions.view, so the calendar and the Home Coming up
-- card show personal dates only to HR, managers, executives and
-- administrators. Payroll, finance, audit and intake roles keep the employee
-- directory but no longer see birthdays or anniversaries.
--
-- INSERT-ONLY, under the no-overwrite rule: the permission is inserted with
-- ON CONFLICT DO NOTHING, and grants are only added (WHERE NOT EXISTS) to
-- system roles. Nothing is updated or deleted, and nobody is given a role.
-- Roles are not per organisation, so new installs get the grants from this
-- migration and core.add_organization_defaults needs no change.

-- 1. The permission.
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('people.occasions.view', 'See birthdays and work anniversaries', 'people')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 2. Grants on the system HR, manager, executive and administrator roles only.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p
  ON p."code" = 'people.occasions.view' AND p."isActive" = true
WHERE r."code" IN ('HR_CLERK', 'HR_LEAVE_OFFICER', 'HR_ADMINISTRATOR', 'HR_PAYROLL_ADMINISTRATOR', 'DEPARTMENT_MANAGER', 'HR_OFFICER', 'EXECUTIVE', 'ADMINISTRATOR', 'SUPER_ADMINISTRATOR', 'SYSTEM_ADMINISTRATOR')
  AND r."isSystem" = true
  AND NOT EXISTS (
    SELECT 1 FROM "core"."role_permissions" x
    WHERE x."roleId" = r."id" AND x."permissionId" = p."id"
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
