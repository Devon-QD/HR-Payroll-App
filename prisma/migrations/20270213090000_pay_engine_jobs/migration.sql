-- Pay engine step 2 (v0.132.0): background pay jobs with progress, retries
-- and restart safety. ADDITIVE ONLY: one new enum and one new table; no
-- existing row is read, changed or deleted. Nothing per organisation, so
-- core.add_organization_defaults needs no change.

CREATE TYPE "payroll"."PayEngineJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'DONE', 'FAILED');

CREATE TABLE "payroll"."pay_engine_jobs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" "payroll"."PayEngineJobStatus" NOT NULL DEFAULT 'QUEUED',
    "payload" JSONB NOT NULL,
    "payRunIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "progressDone" INTEGER NOT NULL DEFAULT 0,
    "progressTotal" INTEGER NOT NULL DEFAULT 0,
    "progressLabel" TEXT,
    "result" JSONB,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "lastError" TEXT,
    "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pay_engine_jobs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pay_engine_jobs_status_runAfter_idx" ON "payroll"."pay_engine_jobs"("status", "runAfter");
CREATE INDEX "pay_engine_jobs_organizationId_createdAt_idx" ON "payroll"."pay_engine_jobs"("organizationId", "createdAt");
