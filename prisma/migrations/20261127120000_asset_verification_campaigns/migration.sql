-- A3-01 Physical verification campaigns (snapshot + observations).
-- Observations never auto-overwrite Asset register rows; reconcile is explicit.

CREATE TYPE "assets"."AssetVerificationCampaignStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED', 'CANCELLED');
CREATE TYPE "assets"."AssetVerificationObservation" AS ENUM ('PENDING', 'OK', 'MISSING', 'DAMAGED', 'UNEXPECTED');
CREATE TYPE "assets"."AssetVerificationReconcileAction" AS ENUM ('NONE', 'UPDATE_CONDITION', 'MARK_LOST', 'MARK_IN_REPAIR');

CREATE TABLE "assets"."asset_verification_campaigns" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "assets"."AssetVerificationCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "scopeLocationId" TEXT,
    "scopeCategory" "assets"."AssetCategory",
    "scopeAssetType" "assets"."AssetType",
    "expectedCount" INTEGER NOT NULL DEFAULT 0,
    "observedCount" INTEGER NOT NULL DEFAULT 0,
    "varianceCount" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "closedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_verification_campaigns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "assets"."asset_verification_lines" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "isUnexpected" BOOLEAN NOT NULL DEFAULT false,
    "snapshotAssetNumber" TEXT NOT NULL,
    "snapshotAssetTag" TEXT,
    "snapshotStatus" "assets"."AssetStatus" NOT NULL,
    "snapshotCondition" "assets"."AssetCondition" NOT NULL,
    "snapshotEmployeeId" TEXT,
    "snapshotEmployeeLabel" TEXT,
    "snapshotLocationId" TEXT,
    "snapshotLocationLabel" TEXT,
    "observation" "assets"."AssetVerificationObservation" NOT NULL DEFAULT 'PENDING',
    "observedCondition" "assets"."AssetCondition",
    "observedNotes" TEXT,
    "observedAt" TIMESTAMP(3),
    "observedByUserId" TEXT,
    "reconcileAction" "assets"."AssetVerificationReconcileAction",
    "reconciledAt" TIMESTAMP(3),
    "reconciledByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_verification_lines_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "asset_verification_campaigns_organizationId_status_createdAt_idx"
  ON "assets"."asset_verification_campaigns"("organizationId", "status", "createdAt");

CREATE INDEX "asset_verification_campaigns_organizationId_createdAt_idx"
  ON "assets"."asset_verification_campaigns"("organizationId", "createdAt");

CREATE INDEX "asset_verification_campaigns_createdByUserId_idx"
  ON "assets"."asset_verification_campaigns"("createdByUserId");

CREATE INDEX "asset_verification_campaigns_closedByUserId_idx"
  ON "assets"."asset_verification_campaigns"("closedByUserId");

CREATE UNIQUE INDEX "asset_verification_lines_campaignId_assetId_key"
  ON "assets"."asset_verification_lines"("campaignId", "assetId");

CREATE INDEX "asset_verification_lines_organizationId_campaignId_observation_idx"
  ON "assets"."asset_verification_lines"("organizationId", "campaignId", "observation");

CREATE INDEX "asset_verification_lines_organizationId_assetId_idx"
  ON "assets"."asset_verification_lines"("organizationId", "assetId");

CREATE INDEX "asset_verification_lines_campaignId_isUnexpected_idx"
  ON "assets"."asset_verification_lines"("campaignId", "isUnexpected");

CREATE INDEX "asset_verification_lines_observedByUserId_idx"
  ON "assets"."asset_verification_lines"("observedByUserId");

CREATE INDEX "asset_verification_lines_reconciledByUserId_idx"
  ON "assets"."asset_verification_lines"("reconciledByUserId");

ALTER TABLE "assets"."asset_verification_campaigns"
  ADD CONSTRAINT "asset_verification_campaigns_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "assets"."asset_verification_campaigns"
  ADD CONSTRAINT "asset_verification_campaigns_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "core"."users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "assets"."asset_verification_campaigns"
  ADD CONSTRAINT "asset_verification_campaigns_closedByUserId_fkey"
  FOREIGN KEY ("closedByUserId") REFERENCES "core"."users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "assets"."asset_verification_lines"
  ADD CONSTRAINT "asset_verification_lines_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "assets"."asset_verification_lines"
  ADD CONSTRAINT "asset_verification_lines_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "assets"."asset_verification_campaigns"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "assets"."asset_verification_lines"
  ADD CONSTRAINT "asset_verification_lines_assetId_fkey"
  FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "assets"."asset_verification_lines"
  ADD CONSTRAINT "asset_verification_lines_observedByUserId_fkey"
  FOREIGN KEY ("observedByUserId") REFERENCES "core"."users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "assets"."asset_verification_lines"
  ADD CONSTRAINT "asset_verification_lines_reconciledByUserId_fkey"
  FOREIGN KEY ("reconciledByUserId") REFERENCES "core"."users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
