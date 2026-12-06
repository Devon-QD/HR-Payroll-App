-- Asset platform slice 1a: scoped asset access grants.
--
-- ADDITIVE ONLY, under the no-overwrite rule: one new table. No existing
-- table is altered and no existing row is inserted, updated or deleted.
-- Existing assets.view / assets.manage holders keep their access through
-- grants the app derives from those permissions at runtime, so nothing
-- changes for anyone until an administrator adds a scoped grant.

CREATE TABLE "assets"."asset_access_grants" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT,
    "roleId" TEXT,
    "actions" TEXT[],
    "organisationWide" BOOLEAN NOT NULL DEFAULT false,
    "categoryCodes" TEXT[],
    "locationIds" TEXT[],
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveUntil" TIMESTAMP(3),
    "reason" TEXT,
    "delegatedFromGrantId" TEXT,
    "createdByUserId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "revokeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asset_access_grants_organizationId_revokedAt_idx" ON "assets"."asset_access_grants"("organizationId", "revokedAt");

-- CreateIndex
CREATE INDEX "asset_access_grants_userId_revokedAt_idx" ON "assets"."asset_access_grants"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "asset_access_grants_roleId_revokedAt_idx" ON "assets"."asset_access_grants"("roleId", "revokedAt");

-- CreateIndex
CREATE INDEX "asset_access_grants_delegatedFromGrantId_idx" ON "assets"."asset_access_grants"("delegatedFromGrantId");

-- AddForeignKey
ALTER TABLE "assets"."asset_access_grants" ADD CONSTRAINT "asset_access_grants_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_access_grants" ADD CONSTRAINT "asset_access_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_access_grants" ADD CONSTRAINT "asset_access_grants_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "core"."roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_access_grants" ADD CONSTRAINT "asset_access_grants_delegatedFromGrantId_fkey" FOREIGN KEY ("delegatedFromGrantId") REFERENCES "assets"."asset_access_grants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Exactly one subject; a grant must name at least one action.
ALTER TABLE "assets"."asset_access_grants"
  ADD CONSTRAINT "asset_access_grants_one_subject"
  CHECK (("userId" IS NULL) <> ("roleId" IS NULL));
ALTER TABLE "assets"."asset_access_grants"
  ADD CONSTRAINT "asset_access_grants_has_actions"
  CHECK ("actions" IS NOT NULL AND cardinality("actions") > 0);
