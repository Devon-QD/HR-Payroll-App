-- 13 roles down to 10 (owner decision, 2026-12-27: "nobody loses access").
--
--   Supervisor / Team Lead + Manager / Department Head  ->  Manager
--   Super Administrator                                 ->  System Administrator
--   Intake Clerk                                        ->  no longer offered
--
-- What it touches, and nothing else:
--   * two permissions ADDED to the built-in Supervisor role, so it allows
--     exactly what Manager / Department Head allows;
--   * that role's built-in name and description, only while they still have
--     the wording it was created with;
--   * three built-in roles switched off ("isActive"), each only when no
--     account, position or asset access rule depends on it. Otherwise it
--     stays on, and Settings -> Replace old roles shows who still needs it.
-- No role, permission or person's role assignment is deleted or changed.
-- New installs create their roles after this runs (prisma/seed-access-roles.ts)
-- and get the same 10. Safe to run again.

-- 1. Manager = Supervisor + what Department Head had on top.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p
  ON p."code" IN ('people.directory.view', 'people.occasions.view') AND p."isActive"
WHERE r."code" = 'SUPERVISOR' AND r."isSystem"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- 2. Its name. The audit entry first, while the old name is still there.
INSERT INTO "audit"."audit_events" ("id", "userId", "organizationId", "moduleKey", "action", "entityType", "entityId", "description", "oldValues", "newValues", "createdAt")
SELECT
  'audit_' || substr(md5('simple-roles:rename:' || r."id"), 1, 24),
  NULL, r."organizationId", 'identity', 'UPDATE', 'Role', r."id",
  'Role tidy-up: Supervisor / Team Lead and Manager / Department Head are now one role, Manager.',
  jsonb_build_object('name', r."name"),
  jsonb_build_object('name', 'Manager', 'permissionsAdded', jsonb_build_array('people.directory.view', 'people.occasions.view')),
  CURRENT_TIMESTAMP
FROM "core"."roles" r
WHERE r."code" = 'SUPERVISOR' AND r."isSystem" AND r."name" = 'Supervisor / Team Lead'
ON CONFLICT ("id") DO NOTHING;

UPDATE "core"."roles"
SET "description" = 'Leads a team or department: approves leave for the people who report to them, and sees the staff directory. No pay or confidential HR data.',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'SUPERVISOR' AND "isSystem"
  AND "description" = 'Direct reports: approvals assigned to them and team availability. No pay or confidential HR data.';

UPDATE "core"."roles"
SET "name" = 'Manager', "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'SUPERVISOR' AND "isSystem" AND "name" = 'Supervisor / Team Lead';

-- 3. The three roles that nobody depends on.
WITH "switched_off" AS (
  UPDATE "core"."roles" AS r
  SET "isActive" = false, "updatedAt" = CURRENT_TIMESTAMP
  FROM (VALUES
    ('DEPARTMENT_MANAGER', 'SUPERVISOR'),
    ('SUPER_ADMINISTRATOR', 'SYSTEM_ADMINISTRATOR'),
    ('INTAKE_CLERK', NULL)
  ) AS m(code, replacement)
  WHERE m.code = r."code" AND r."isSystem" AND r."isActive"
    -- Every account holding it (closed accounts too, in case one is reopened)
    -- already has the replacement, for at least as long.
    AND NOT EXISTS (
      SELECT 1 FROM "core"."user_roles" held
      WHERE held."roleId" = r."id"
        AND held."status" IN ('ACTIVE', 'PENDING')
        AND (held."effectiveUntil" IS NULL OR held."effectiveUntil" >= CURRENT_TIMESTAMP)
        AND NOT EXISTS (
          SELECT 1
          FROM "core"."user_roles" other
          JOIN "core"."roles" kept ON kept."id" = other."roleId"
          WHERE other."userId" = held."userId"
            AND other."status" = 'ACTIVE'
            AND other."effectiveFrom" <= CURRENT_TIMESTAMP
            AND (other."effectiveUntil" IS NULL OR other."effectiveUntil" >= held."effectiveUntil")
            AND kept."code" = m.replacement
            AND kept."isActive"
            -- and the replacement really allows everything this role allows.
            AND NOT EXISTS (
              SELECT 1 FROM "core"."role_permissions" need
              WHERE need."roleId" = r."id"
                AND NOT EXISTS (
                  SELECT 1 FROM "core"."role_permissions" has
                  WHERE has."roleId" = kept."id" AND has."permissionId" = need."permissionId"
                )
            )
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM "hr"."positions" p
      JOIN "hr"."departments" d ON d."id" = p."departmentId"
      WHERE p."systemRoleCode" = r."code" AND d."organizationId" = r."organizationId"
    )
    AND NOT EXISTS (
      SELECT 1 FROM "assets"."asset_access_grants" g
      WHERE g."roleId" = r."id" AND g."revokedAt" IS NULL
    )
  RETURNING r."id", r."organizationId", r."name", m.replacement
)
INSERT INTO "audit"."audit_events" ("id", "userId", "organizationId", "moduleKey", "action", "entityType", "entityId", "description", "oldValues", "newValues", "createdAt")
SELECT
  'audit_' || substr(md5('simple-roles:retire:' || t."id"), 1, 24),
  NULL, t."organizationId", 'identity', 'RETIRE_ROLE', 'Role', t."id",
  'Role tidy-up: switched off ' || t."name" || '. Nobody depended on it.',
  jsonb_build_object('isActive', true),
  jsonb_build_object('isActive', false, 'replacedBy', t.replacement),
  CURRENT_TIMESTAMP
FROM "switched_off" t
ON CONFLICT ("id") DO NOTHING;
