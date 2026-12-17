-- NIS benefit offset (release A, tax and NIS): a leave type can take the NIS
-- benefit paid for a leave off pay; each leave's benefit amount is kept once,
-- with who recorded it and the run that took it off. Additive only.
-- AlterTable
ALTER TABLE "hr"."leave_types" ADD COLUMN     "offsetsNisBenefit" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "payroll"."nis_benefit_offsets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "leaveRequestId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "recordedByUserId" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3),
    "paidPayRunId" TEXT,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "nis_benefit_offsets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "nis_benefit_offsets_leaveRequestId_key" ON "payroll"."nis_benefit_offsets"("leaveRequestId");

-- CreateIndex
CREATE INDEX "nis_benefit_offsets_organizationId_employeeId_idx" ON "payroll"."nis_benefit_offsets"("organizationId", "employeeId");

-- AddForeignKey
ALTER TABLE "payroll"."nis_benefit_offsets" ADD CONSTRAINT "nis_benefit_offsets_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."nis_benefit_offsets" ADD CONSTRAINT "nis_benefit_offsets_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "hr"."leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

