-- v0.44.0: Settings → Backups. A new, empty table the backup scripts on the
-- server write each run into (nightly, "Back up now" and "Test"). Additive:
-- no existing table or row is changed.

-- CreateTable
CREATE TABLE "core"."backup_runs" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'BACKUP',
    "trigger" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "requestedByUserId" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "fileName" TEXT,
    "bytes" BIGINT,
    "usbState" TEXT,
    "networkState" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "backup_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "backup_runs_status_requestedAt_idx" ON "core"."backup_runs"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "backup_runs_requestedAt_idx" ON "core"."backup_runs"("requestedAt");

