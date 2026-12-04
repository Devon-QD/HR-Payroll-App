-- One-off role tidy-up (v0.44.0), approved by the owner on 2026-12-04.
-- Touches ONLY the grants and the one account listed below, each by its id,
-- and only while it is still active; every change gets an audit entry.
-- Nothing is deleted: grants are marked REVOKED and the account DISABLED.
-- Safe to run again (it then changes nothing).
--
--   Ryan (General Manager): Executive + Supervisor. Revoked: System
--     Administrator, Administrator, Leave Approver (old duplicate of
--     Supervisor). Added: Executive.
--   Kathy Ann (Senior HR Officer): keeps HR Officer. Revoked: HR
--     Administrator (old role; its only extra was managing assets).
--   Second Devon account (not linked to an employee): disabled, its roles
--     revoked and its sign-ins ended. The main Devon account is unchanged.

-- 1. Audit entries for the grants being revoked (while still ACTIVE).
INSERT INTO "audit"."audit_events" ("id", "userId", "organizationId", "moduleKey", "action", "entityType", "entityId", "description", "oldValues", "newValues", "createdAt")
SELECT
  'audit_' || substr(md5('role-tidy-up-2026-12:revoke:' || ur."id"), 1, 24),
  NULL,
  u."organizationId",
  'administration',
  'UPDATE',
  'UserRole',
  ur."id",
  'Role tidy-up (v0.44.0, owner-approved): removed ' || r."name" || ' from ' || coalesce(u."firstName", 'a user') || '.',
  jsonb_build_object('status', ur."status", 'role', r."code", 'userId', ur."userId"),
  jsonb_build_object('status', 'REVOKED', 'role', r."code", 'userId', ur."userId"),
  CURRENT_TIMESTAMP
FROM "core"."user_roles" ur
JOIN "core"."users" u ON u."id" = ur."userId"
JOIN "core"."roles" r ON r."id" = ur."roleId"
WHERE ur."status" = 'ACTIVE'
  AND ur."id" IN (
    'cmx56nc7j001c01s016a4uj98', -- Ryan: Administrator
    'cmrmw155z0002wzsb9qixylng', -- Ryan: System Administrator
    'cmrmwx4is000035sb4wphzupe', -- Ryan: Leave Approver
    'cmx1cd7l2000d01pbw90mcfxv', -- Kathy Ann: HR Administrator
    'cmx5gy3g1000a01mkfiwiedix', -- second Devon account: Administrator
    'cmrlx13k9001f8usb00clqvnx'  -- second Devon account: System Administrator
  )
ON CONFLICT ("id") DO NOTHING;

-- 2. Revoke those grants.
UPDATE "core"."user_roles"
SET "status" = 'REVOKED', "revokedAt" = CURRENT_TIMESTAMP, "reason" = 'Role tidy-up (v0.44.0, owner-approved 2026-12-04)', "updatedAt" = CURRENT_TIMESTAMP
WHERE "status" = 'ACTIVE'
  AND "id" IN (
    'cmx56nc7j001c01s016a4uj98',
    'cmrmw155z0002wzsb9qixylng',
    'cmrmwx4is000035sb4wphzupe',
    'cmx1cd7l2000d01pbw90mcfxv',
    'cmx5gy3g1000a01mkfiwiedix',
    'cmrlx13k9001f8usb00clqvnx'
  );

-- 3. Ryan: add Executive (manual grant), unless he already has it.
INSERT INTO "core"."user_roles" ("id", "userId", "roleId", "status", "effectiveFrom", "assignedAt", "reason", "source", "createdAt", "updatedAt")
SELECT
  'ur_' || substr(md5('role-tidy-up-2026-12:executive:' || u."id"), 1, 22),
  u."id",
  r."id",
  'ACTIVE',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP,
  'Role tidy-up (v0.44.0, owner-approved 2026-12-04)',
  'MANUAL',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "core"."users" u
JOIN "core"."roles" r ON r."code" = 'EXECUTIVE' AND r."isActive"
WHERE u."id" = 'cmrmw15550000wzsb5z9xyfp0'
  AND NOT EXISTS (
    SELECT 1 FROM "core"."user_roles" x
    WHERE x."userId" = u."id" AND x."roleId" = r."id" AND x."status" IN ('ACTIVE', 'PENDING')
  )
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "audit"."audit_events" ("id", "userId", "organizationId", "moduleKey", "action", "entityType", "entityId", "description", "newValues", "createdAt")
SELECT
  'audit_' || substr(md5('role-tidy-up-2026-12:executive:' || ur."id"), 1, 24),
  NULL,
  u."organizationId",
  'administration',
  'CREATE',
  'UserRole',
  ur."id",
  'Role tidy-up (v0.44.0, owner-approved): gave ' || coalesce(u."firstName", 'a user') || ' the Executive role.',
  jsonb_build_object('status', 'ACTIVE', 'role', 'EXECUTIVE', 'userId', u."id"),
  CURRENT_TIMESTAMP
FROM "core"."user_roles" ur
JOIN "core"."users" u ON u."id" = ur."userId"
WHERE ur."id" = 'ur_' || substr(md5('role-tidy-up-2026-12:executive:cmrmw15550000wzsb5z9xyfp0'), 1, 22)
ON CONFLICT ("id") DO NOTHING;

-- 4. Second Devon account: disable it and end its sign-ins.
INSERT INTO "audit"."audit_events" ("id", "userId", "organizationId", "moduleKey", "action", "entityType", "entityId", "description", "oldValues", "newValues", "createdAt")
SELECT
  'audit_' || substr(md5('role-tidy-up-2026-12:disable:' || u."id"), 1, 24),
  NULL,
  u."organizationId",
  'administration',
  'UPDATE',
  'User',
  u."id",
  'Role tidy-up (v0.44.0, owner-approved): disabled the second administrator account not linked to an employee (kept for audit).',
  jsonb_build_object('isActive', u."isActive", 'status', u."status"),
  jsonb_build_object('isActive', false, 'status', 'DISABLED'),
  CURRENT_TIMESTAMP
FROM "core"."users" u
WHERE u."id" = 'user-devon-admin' AND u."employeeId" IS NULL AND (u."isActive" OR u."status" <> 'DISABLED')
ON CONFLICT ("id") DO NOTHING;

UPDATE "core"."users"
SET "isActive" = false, "status" = 'DISABLED', "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'user-devon-admin' AND "employeeId" IS NULL AND ("isActive" OR "status" <> 'DISABLED');

UPDATE "core"."user_sessions"
SET "revokedAt" = CURRENT_TIMESTAMP, "revokeReason" = 'Account disabled (role tidy-up)'
WHERE "userId" = 'user-devon-admin' AND "revokedAt" IS NULL;
