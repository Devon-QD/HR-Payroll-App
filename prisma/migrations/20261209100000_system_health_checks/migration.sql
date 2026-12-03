-- System health checks (uptime alerts).
--
-- ADDITIVE ONLY, under the no-overwrite rule: one new table. No existing
-- table is altered and no existing row is inserted, updated or deleted.

-- CreateTable
CREATE TABLE "core"."system_health_checks" (
    "id" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ok" BOOLEAN NOT NULL,
    "problems" JSONB NOT NULL DEFAULT '[]',
    "gapMinutes" INTEGER,

    CONSTRAINT "system_health_checks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "system_health_checks_checkedAt_idx" ON "core"."system_health_checks"("checkedAt");
