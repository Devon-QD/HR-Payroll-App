-- "No pay" months per employee (owner request, 9 Dec 2026).
-- Additive and idempotent: one new table; no existing rows are changed.

CREATE TABLE IF NOT EXISTS "payroll"."payroll_suspensions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "reason" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "endedAt" TIMESTAMP(3),
    "endedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_suspensions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "payroll_suspensions_organizationId_endedAt_idx"
    ON "payroll"."payroll_suspensions"("organizationId", "endedAt");

CREATE INDEX IF NOT EXISTS "payroll_suspensions_employeeId_endedAt_idx"
    ON "payroll"."payroll_suspensions"("employeeId", "endedAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'payroll_suspensions_employeeId_fkey'
    ) THEN
        ALTER TABLE "payroll"."payroll_suspensions"
            ADD CONSTRAINT "payroll_suspensions_employeeId_fkey"
            FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
