-- Who's Out visibility (owner decision 10 Dec 2026): one new permission,
-- leave.view_all, so the General Manager (or whoever holds it) sees everyone's
-- leave on Who's Out whatever the visibility setting is.
--
-- INSERT-ONLY, under the no-overwrite rule: the permission is inserted with
-- ON CONFLICT DO NOTHING, and grants are only added (WHERE NOT EXISTS) to the
-- system EXECUTIVE and SYSTEM_ADMINISTRATOR roles. Nothing is updated or
-- deleted, and nobody is given a role.

-- 1. The permission.
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('leave.view_all', 'See everyone''s leave on Who''s Out, whatever the visibility setting', 'leave')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 2. Grants on the system Executive and System Administrator roles only.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p
  ON p."code" = 'leave.view_all' AND p."isActive" = true
WHERE r."code" IN ('EXECUTIVE', 'SYSTEM_ADMINISTRATOR')
  AND r."isSystem" = true
  AND NOT EXISTS (
    SELECT 1 FROM "core"."role_permissions" x
    WHERE x."roleId" = r."id" AND x."permissionId" = p."id"
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
