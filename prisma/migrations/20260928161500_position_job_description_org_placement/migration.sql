-- AlterTable
ALTER TABLE "hr"."positions" ADD COLUMN     "subDepartmentId" TEXT;
ALTER TABLE "hr"."positions" ADD COLUMN     "headOfDepartmentPositionId" TEXT;

-- CreateIndex
CREATE INDEX "positions_subDepartmentId_idx" ON "hr"."positions"("subDepartmentId");
CREATE INDEX "positions_headOfDepartmentPositionId_idx" ON "hr"."positions"("headOfDepartmentPositionId");

-- AddForeignKey
ALTER TABLE "hr"."positions" ADD CONSTRAINT "positions_subDepartmentId_fkey" FOREIGN KEY ("subDepartmentId") REFERENCES "hr"."departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "hr"."positions" ADD CONSTRAINT "positions_headOfDepartmentPositionId_fkey" FOREIGN KEY ("headOfDepartmentPositionId") REFERENCES "hr"."positions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
