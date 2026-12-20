-- Which organisation each email belongs to, so Administration → Emails lists
-- only the signed-in organisation's mail (database audit 2026-12-19).
-- Additive: existing rows stay NULL; the list still finds them through the
-- recipient's account, as before. No row is changed.
ALTER TABLE "notifications"."email_deliveries" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

CREATE INDEX IF NOT EXISTS "email_deliveries_organizationId_createdAt_idx" ON "notifications"."email_deliveries"("organizationId", "createdAt");

ALTER TABLE "notifications"."email_deliveries" ADD CONSTRAINT "email_deliveries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
