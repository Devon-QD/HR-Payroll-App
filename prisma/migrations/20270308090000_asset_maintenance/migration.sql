-- v0.200.0: asset maintenance records and schedules. Additive: two new tables.
CREATE TABLE "assets"."maintenance_schedules" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "everyMonths" INTEGER NOT NULL,
  "nextDueOn" DATE NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "maintenance_schedules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "maintenance_schedules_everyMonths_check" CHECK ("everyMonths" BETWEEN 1 AND 120)
);
CREATE INDEX "maintenance_schedules_organizationId_isActive_nextDueOn_idx" ON "assets"."maintenance_schedules"("organizationId", "isActive", "nextDueOn");
CREATE INDEX "maintenance_schedules_assetId_idx" ON "assets"."maintenance_schedules"("assetId");
ALTER TABLE "assets"."maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "assets"."maintenance" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "performedOn" DATE NOT NULL,
  "cost" DECIMAL(14,2),
  "currencyCode" TEXT NOT NULL DEFAULT 'TTD',
  "supplierId" TEXT,
  "reference" TEXT,
  "notes" TEXT,
  "scheduleId" TEXT,
  "recordedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "maintenance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "maintenance_kind_check" CHECK ("kind" IN ('SERVICE', 'REPAIR', 'INSPECTION', 'OTHER')),
  CONSTRAINT "maintenance_cost_check" CHECK ("cost" IS NULL OR "cost" >= 0)
);
CREATE INDEX "maintenance_organizationId_performedOn_idx" ON "assets"."maintenance"("organizationId", "performedOn");
CREATE INDEX "maintenance_assetId_performedOn_idx" ON "assets"."maintenance"("assetId", "performedOn");
CREATE INDEX "maintenance_supplierId_idx" ON "assets"."maintenance"("supplierId");
CREATE INDEX "maintenance_scheduleId_idx" ON "assets"."maintenance"("scheduleId");
ALTER TABLE "assets"."maintenance" ADD CONSTRAINT "maintenance_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assets"."maintenance" ADD CONSTRAINT "maintenance_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "inventory"."suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "assets"."maintenance" ADD CONSTRAINT "maintenance_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "assets"."maintenance_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;
