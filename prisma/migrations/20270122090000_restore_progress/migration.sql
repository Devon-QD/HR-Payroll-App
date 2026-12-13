-- Settings → Backups → Restore: which step the server is on and how far along,
-- for the progress window. Additive: two empty columns, no row is changed.

-- AlterTable
ALTER TABLE "core"."backup_runs" ADD COLUMN "stage" TEXT,
ADD COLUMN "progress" INTEGER;
