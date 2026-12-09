-- Records & Governance R2: links between references and other records,
-- project codes for {PROJECT} numbering, and an optional payroll check.
-- Additive only: new table, new nullable/defaulted columns, a widened check.

-- ------------------------------------------------------------------ links
CREATE TABLE IF NOT EXISTS "core"."registry_links" (
  "id"              TEXT NOT NULL,
  "organizationId"  TEXT NOT NULL,
  "recordId"        TEXT NOT NULL,
  "targetType"      TEXT NOT NULL,
  "targetId"        TEXT NOT NULL,
  "relation"        TEXT NOT NULL DEFAULT 'RELATES_TO',
  "note"            TEXT,
  "createdByUserId" TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "removedAt"       TIMESTAMP(3),
  "removedByUserId" TEXT,
  "removeReason"    TEXT,
  CONSTRAINT "registry_links_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "registry_links_target_check" CHECK ("targetType" IN
    ('REGISTRY_RECORD', 'EMPLOYEE', 'DEPARTMENT', 'ASSET', 'CONTRACT', 'PAY_RUN', 'PAYROLL_RECURRING_ITEM')),
  CONSTRAINT "registry_links_relation_check" CHECK ("relation" IN
    ('RELATES_TO', 'AUTHORISES', 'RESPONDS_TO', 'IMPLEMENTS', 'REFERS_TO')),
  CONSTRAINT "registry_links_not_self_check" CHECK (NOT ("targetType" = 'REGISTRY_RECORD' AND "targetId" = "recordId"))
);

CREATE INDEX IF NOT EXISTS "registry_links_organizationId_targetType_targetId_idx"
  ON "core"."registry_links" ("organizationId", "targetType", "targetId");
CREATE INDEX IF NOT EXISTS "registry_links_recordId_idx" ON "core"."registry_links" ("recordId");
-- One live link per record and target; removed links stay as history.
CREATE UNIQUE INDEX IF NOT EXISTS "registry_links_live_unique"
  ON "core"."registry_links" ("recordId", "targetType", "targetId") WHERE "removedAt" IS NULL;

DO $$ BEGIN
  ALTER TABLE "core"."registry_links" ADD CONSTRAINT "registry_links_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "core"."registry_links" ADD CONSTRAINT "registry_links_recordId_fkey"
    FOREIGN KEY ("recordId") REFERENCES "core"."registry_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ------------------------------------------------------------ project code
ALTER TABLE "core"."registry_records" ADD COLUMN IF NOT EXISTS "projectCode" TEXT;

ALTER TABLE "core"."numbering_scheme_versions" DROP CONSTRAINT IF EXISTS "numbering_scheme_versions_scope_check";
ALTER TABLE "core"."numbering_scheme_versions"
  ADD CONSTRAINT "numbering_scheme_versions_scope_check"
    CHECK ("scope" IN ('ORGANISATION', 'DEPARTMENT', 'LOCATION', 'BRANCH', 'PROJECT'));

-- --------------------------------------------------------- payroll check
ALTER TABLE "payroll"."payroll_component_definitions"
  ADD COLUMN IF NOT EXISTS "requiresRegistryApproval" BOOLEAN NOT NULL DEFAULT false;
