-- Several emergency contacts per employee (owner request, 9 Dec 2026).
-- Additive and idempotent: a new table, then each employee's existing
-- contact copied in as their first one. The employee columns are left
-- exactly as they are (they now mirror the first contact).

CREATE TABLE IF NOT EXISTS "hr"."employee_emergency_contacts" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT,
    "relationship" TEXT,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_emergency_contacts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "employee_emergency_contacts_employeeId_position_idx"
    ON "hr"."employee_emergency_contacts"("employeeId", "position");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'employee_emergency_contacts_employeeId_fkey'
    ) THEN
        ALTER TABLE "hr"."employee_emergency_contacts"
            ADD CONSTRAINT "employee_emergency_contacts_employeeId_fkey"
            FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- Copy each existing contact, only for employees with none in the new table yet.
INSERT INTO "hr"."employee_emergency_contacts"
    ("id", "employeeId", "position", "name", "relationship", "phone", "createdAt", "updatedAt")
SELECT
    'eec_' || e."id",
    e."id",
    0,
    NULLIF(BTRIM(e."emergencyContactName"), ''),
    NULLIF(BTRIM(e."emergencyContactRelationship"), ''),
    NULLIF(BTRIM(e."emergencyContactPhone"), ''),
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "hr"."employees" e
WHERE (NULLIF(BTRIM(e."emergencyContactName"), '') IS NOT NULL
       OR NULLIF(BTRIM(e."emergencyContactPhone"), '') IS NOT NULL)
  AND NOT EXISTS (
      SELECT 1 FROM "hr"."employee_emergency_contacts" c WHERE c."employeeId" = e."id"
  );
