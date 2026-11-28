-- StoredFile version chain: new upload can point at the file it replaces.
ALTER TABLE "hr"."stored_files"
  ADD COLUMN IF NOT EXISTS "replacesFileId" TEXT;

CREATE INDEX IF NOT EXISTS "stored_files_replacesFileId_idx"
  ON "hr"."stored_files"("replacesFileId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'stored_files_replacesFileId_fkey'
  ) THEN
    ALTER TABLE "hr"."stored_files"
      ADD CONSTRAINT "stored_files_replacesFileId_fkey"
      FOREIGN KEY ("replacesFileId")
      REFERENCES "hr"."stored_files"("id")
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;
END $$;
