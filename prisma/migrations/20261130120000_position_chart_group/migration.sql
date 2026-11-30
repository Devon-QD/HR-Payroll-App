-- CreateEnum
CREATE TYPE "hr"."PositionChartGroup" AS ENUM ('GOVERNANCE');

-- AlterTable
ALTER TABLE "hr"."positions" ADD COLUMN "chartGroup" "hr"."PositionChartGroup";

-- CreateIndex
CREATE INDEX "positions_chartGroup_idx" ON "hr"."positions"("chartGroup");

-- Backfill board seats (department code BOARD) as governance for chart/leave skip.
UPDATE "hr"."positions" AS p
SET "chartGroup" = 'GOVERNANCE'
FROM "hr"."departments" AS d
WHERE p."departmentId" = d.id
  AND d.code = 'BOARD'
  AND p."chartGroup" IS NULL;
