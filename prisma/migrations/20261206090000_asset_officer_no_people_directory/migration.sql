-- Asset Officer: no People directory (owner decision, 2 Dec 2026).
--
-- The Asset Officer works only in Assets. Holders are shown on the Assets
-- holder page (name, position, department, assets), never on the person's
-- record. This removes exactly one grant: people.directory.view from the
-- ASSET_OFFICER role. No other role, permission, user or record changes,
-- and anyone who also holds another role keeps what that role gives.
DELETE FROM "core"."role_permissions" rp
USING "core"."roles" r, "core"."permissions" p
WHERE rp."roleId" = r."id"
  AND rp."permissionId" = p."id"
  AND r."code" = 'ASSET_OFFICER'
  AND p."code" = 'people.directory.view';
