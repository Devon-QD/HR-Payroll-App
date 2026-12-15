-- Pay engine: hours for daily-paid and hourly-paid staff. Additive.
CREATE TYPE "payroll"."TimeSheetStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED');

CREATE TABLE "payroll"."time_sheets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "status" "payroll"."TimeSheetStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "returnNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "time_sheets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payroll"."time_entries" (
    "id" TEXT NOT NULL,
    "timeSheetId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "hours" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "time_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "time_sheets_employeeId_periodKey_key" ON "payroll"."time_sheets"("employeeId", "periodKey");
CREATE INDEX "time_sheets_organizationId_periodKey_status_idx" ON "payroll"."time_sheets"("organizationId", "periodKey", "status");
CREATE UNIQUE INDEX "time_entries_timeSheetId_date_key" ON "payroll"."time_entries"("timeSheetId", "date");

ALTER TABLE "payroll"."time_sheets" ADD CONSTRAINT "time_sheets_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll"."time_entries" ADD CONSTRAINT "time_entries_timeSheetId_fkey" FOREIGN KEY ("timeSheetId") REFERENCES "payroll"."time_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hours are entered between 0 and 24 a day.
ALTER TABLE "payroll"."time_entries" ADD CONSTRAINT "time_entries_hours_check" CHECK ("hours" >= 0 AND "hours" <= 24);
