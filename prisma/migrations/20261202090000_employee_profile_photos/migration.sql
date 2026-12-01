-- Employee profile photos (record page v2).
--
-- ADDITIVE ONLY: creates one new table and inserts one new setting row per
-- organisation that does not have it yet. No existing table is altered and
-- no existing row is updated or deleted.

CREATE TABLE "hr"."employee_profile_photos" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "uploadedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_profile_photos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "employee_profile_photos_employeeId_key" ON "hr"."employee_profile_photos"("employeeId");
CREATE INDEX "employee_profile_photos_organizationId_idx" ON "hr"."employee_profile_photos"("organizationId");
CREATE INDEX "employee_profile_photos_storedFileId_idx" ON "hr"."employee_profile_photos"("storedFileId");

ALTER TABLE "hr"."employee_profile_photos" ADD CONSTRAINT "employee_profile_photos_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."employee_profile_photos" ADD CONSTRAINT "employee_profile_photos_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."employee_profile_photos" ADD CONSTRAINT "employee_profile_photos_storedFileId_fkey" FOREIGN KEY ("storedFileId") REFERENCES "hr"."stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Self-service photo changes: off by default. Editable under
-- Administration → Settings (people.self_service_profile_photo).
INSERT INTO "core"."domain_settings" (
  "id", "organizationId", "settingCode", "moduleKey", "name", "description",
  "dataType", "value", "isSensitive", "status", "effectiveFrom", "version",
  "createdAt", "updatedAt"
)
SELECT
  'dset_' || substr(md5(o."id" || ':people.self_service_profile_photo'), 1, 24),
  o."id",
  'people.self_service_profile_photo',
  'hr',
  'Employees can change their own photo',
  'When true, employees can upload, replace or remove their own profile photo from My Profile. HR (people.manage) can always change photos.',
  'BOOLEAN',
  'false'::jsonb,
  false,
  'ACTIVE',
  CURRENT_TIMESTAMP,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "core"."organizations" o
ON CONFLICT ("organizationId", "settingCode") DO NOTHING;
