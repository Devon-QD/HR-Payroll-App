-- Plan my leave: saved plans (drafts) before they are sent. Additive: a new
-- table only; nothing existing changes.
-- CreateTable
CREATE TABLE "hr"."leave_plan_drafts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "leaveBalanceId" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_plan_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leave_plan_drafts_createdByUserId_startDate_idx" ON "hr"."leave_plan_drafts"("createdByUserId", "startDate");

-- CreateIndex
CREATE INDEX "leave_plan_drafts_employeeId_idx" ON "hr"."leave_plan_drafts"("employeeId");

-- AddForeignKey
ALTER TABLE "hr"."leave_plan_drafts" ADD CONSTRAINT "leave_plan_drafts_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

