-- Records & Governance R4d: API keys for the Registry integration API.
-- Additive and idempotent: one new table.

CREATE TABLE IF NOT EXISTS "core"."registry_api_keys" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    CONSTRAINT "registry_api_keys_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "registry_api_keys_prefix_key" ON "core"."registry_api_keys"("prefix");
CREATE INDEX IF NOT EXISTS "registry_api_keys_organizationId_idx" ON "core"."registry_api_keys"("organizationId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registry_api_keys_organizationId_fkey') THEN
    ALTER TABLE "core"."registry_api_keys" ADD CONSTRAINT "registry_api_keys_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
