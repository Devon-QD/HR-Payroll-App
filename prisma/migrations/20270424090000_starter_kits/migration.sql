-- Starter kits: what a new person usually gets, put on the counter's ticket in one tap.
-- Additive: one new, empty table. No row is changed.
CREATE TABLE "inventory"."starter_kits" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "lines" JSONB NOT NULL,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "starter_kits_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "starter_kits_organizationId_name_key" ON "inventory"."starter_kits"("organizationId", "name");
