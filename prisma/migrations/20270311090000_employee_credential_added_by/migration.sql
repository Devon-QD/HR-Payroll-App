-- Who added a credential, so employees can delete what they added themselves.
-- Additive: existing rows stay NULL (added by HR before this release).
ALTER TABLE "hr"."employee_credentials" ADD COLUMN IF NOT EXISTS "addedByUserId" TEXT;
