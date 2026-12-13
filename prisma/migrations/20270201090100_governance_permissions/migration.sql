-- Organisation & Governance permissions.
--
-- INSERT-ONLY, under the no-overwrite rule: permissions are inserted with
-- ON CONFLICT DO NOTHING and granted only to the System Administrator role.
-- Nobody is given a role, and being a manager grants none of these.
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, 'governance', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('governance.view', 'See the organisation chart, relationships, authority and workflows'),
  ('governance.manage', 'Change relationships, positions and workflow rules'),
  ('governance.authority.manage', 'Grant and end signing authority'),
  ('governance.workflow.publish', 'Publish approval workflows and switch leave to them')
) AS v(code, name)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."moduleKey" = 'governance' AND p."isActive" = true
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
  AND r."isSystem" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
