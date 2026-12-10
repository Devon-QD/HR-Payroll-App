-- Restore a backup from Settings → Backups (owner request, 10 Dec 2026).
-- Additive and idempotent: one new table and two nullable columns; no
-- existing rows are changed.

-- The uploaded bundle and its passphrase (encrypted; cleared by the server
-- as soon as it picks the request up) for a RESTORE request.
ALTER TABLE "core"."backup_runs" ADD COLUMN IF NOT EXISTS "uploadName" TEXT;
ALTER TABLE "core"."backup_runs" ADD COLUMN IF NOT EXISTS "secretCipher" TEXT;

-- Pauses set by the server after a restore: background jobs and outgoing
-- email stay off until an administrator resumes them.
CREATE TABLE IF NOT EXISTS "core"."operation_holds" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "releasedByUserId" TEXT,

    CONSTRAINT "operation_holds_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "operation_holds_scope_releasedAt_idx"
    ON "core"."operation_holds" ("scope", "releasedAt");
