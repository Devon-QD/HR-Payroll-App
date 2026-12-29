-- Vehicles: what the odometer read and when, and service due by distance as
-- well as by date, whichever comes first. Additive: one new, empty table and
-- two empty columns. Schedules already set keep their dates and stay by date.
CREATE TABLE "assets"."odometer_readings" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "km" INTEGER NOT NULL,
  "readOn" DATE NOT NULL,
  "maintenanceId" TEXT,
  "recordedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "odometer_readings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "odometer_readings_km" CHECK ("km" BETWEEN 0 AND 5000000)
);
CREATE INDEX "odometer_readings_assetId_readOn_km_idx" ON "assets"."odometer_readings"("assetId", "readOn", "km");
CREATE INDEX "odometer_readings_organizationId_readOn_idx" ON "assets"."odometer_readings"("organizationId", "readOn");
CREATE UNIQUE INDEX "odometer_readings_maintenanceId_key" ON "assets"."odometer_readings"("maintenanceId");
ALTER TABLE "assets"."odometer_readings" ADD CONSTRAINT "odometer_readings_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- The reading taken at a service is part of it, and goes with it.
ALTER TABLE "assets"."odometer_readings" ADD CONSTRAINT "odometer_readings_maintenanceId_fkey" FOREIGN KEY ("maintenanceId") REFERENCES "assets"."maintenance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "assets"."maintenance_schedules" ADD COLUMN "everyKm" INTEGER, ADD COLUMN "nextDueKm" INTEGER;
ALTER TABLE "assets"."maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_km" CHECK (("everyKm" IS NULL) = ("nextDueKm" IS NULL) AND ("everyKm" IS NULL OR "everyKm" > 0));
