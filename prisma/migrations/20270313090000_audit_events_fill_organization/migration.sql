-- Fill in the organisation on old audit entries (owner approved 2026-12-20).
--
-- Older audit entries were written before audit events carried an
-- organisation, and entries with no signed-in user were never back-filled by
-- 20260718910000. On an install with exactly ONE organisation every such
-- entry can only belong to that organisation, so it is set here.
--
-- Only "organizationId" is set, only where it is still empty, and only when
-- the install has exactly one organisation. Installs with several
-- organisations are left untouched (their empty entries stay empty), which is
-- why the column stays nullable. No other column of any audit entry changes.
-- audit.audit_events has no trigger refusing updates, so no bypass is needed.
-- Safe to re-run: a second run finds no empty rows.

UPDATE "audit"."audit_events"
SET "organizationId" = (SELECT "id" FROM "core"."organizations" LIMIT 1)
WHERE "organizationId" IS NULL
  AND (SELECT count(*) FROM "core"."organizations") = 1;
