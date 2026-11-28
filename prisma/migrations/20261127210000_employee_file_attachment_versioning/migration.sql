-- Current-pointer storedFileId for employee file pack attachments (version chain).
ALTER TABLE "hr"."employee_credentials"
  ADD COLUMN IF NOT EXISTS "storedFileId" TEXT;

ALTER TABLE "hr"."employee_training_records"
  ADD COLUMN IF NOT EXISTS "storedFileId" TEXT;

ALTER TABLE "hr"."employee_qualification_documents"
  ADD COLUMN IF NOT EXISTS "storedFileId" TEXT;

ALTER TABLE "hr"."employee_file_checklist_items"
  ADD COLUMN IF NOT EXISTS "storedFileId" TEXT;

CREATE INDEX IF NOT EXISTS "employee_credentials_storedFileId_idx"
  ON "hr"."employee_credentials"("storedFileId");

CREATE INDEX IF NOT EXISTS "employee_training_records_storedFileId_idx"
  ON "hr"."employee_training_records"("storedFileId");

CREATE INDEX IF NOT EXISTS "employee_qualification_documents_storedFileId_idx"
  ON "hr"."employee_qualification_documents"("storedFileId");

CREATE INDEX IF NOT EXISTS "employee_file_checklist_items_storedFileId_idx"
  ON "hr"."employee_file_checklist_items"("storedFileId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'employee_credentials_storedFileId_fkey'
  ) THEN
    ALTER TABLE "hr"."employee_credentials"
      ADD CONSTRAINT "employee_credentials_storedFileId_fkey"
      FOREIGN KEY ("storedFileId")
      REFERENCES "hr"."stored_files"("id")
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'employee_training_records_storedFileId_fkey'
  ) THEN
    ALTER TABLE "hr"."employee_training_records"
      ADD CONSTRAINT "employee_training_records_storedFileId_fkey"
      FOREIGN KEY ("storedFileId")
      REFERENCES "hr"."stored_files"("id")
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'employee_qualification_documents_storedFileId_fkey'
  ) THEN
    ALTER TABLE "hr"."employee_qualification_documents"
      ADD CONSTRAINT "employee_qualification_documents_storedFileId_fkey"
      FOREIGN KEY ("storedFileId")
      REFERENCES "hr"."stored_files"("id")
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'employee_file_checklist_items_storedFileId_fkey'
  ) THEN
    ALTER TABLE "hr"."employee_file_checklist_items"
      ADD CONSTRAINT "employee_file_checklist_items_storedFileId_fkey"
      FOREIGN KEY ("storedFileId")
      REFERENCES "hr"."stored_files"("id")
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;
END $$;
