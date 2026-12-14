-- Assumption of duty: one form per leave return and per new contract.
-- Adds one empty table. No existing row is changed.
CREATE TABLE "hr"."duty_sign_offs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AWAITING_EMPLOYEE',
    "leaveRequestId" TEXT,
    "contractId" TEXT,
    "details" JSONB NOT NULL,
    "expectedOn" TIMESTAMP(3) NOT NULL,
    "supervisorUserId" TEXT,
    "employeeSignedAt" TIMESTAMP(3),
    "employeeSignedByUserId" TEXT,
    "employeeSignedName" TEXT,
    "resumedOn" TIMESTAMP(3),
    "employeeNote" TEXT,
    "onPaper" BOOLEAN NOT NULL DEFAULT false,
    "supervisorSignedAt" TIMESTAMP(3),
    "supervisorSignedByUserId" TEXT,
    "supervisorSignedName" TEXT,
    "confirmedOn" TIMESTAMP(3),
    "supervisorNote" TEXT,
    "notBackAt" TIMESTAMP(3),
    "notBackByUserId" TEXT,
    "notBackNote" TEXT,
    "settledAt" TIMESTAMP(3),
    "settledByUserId" TEXT,
    "settledNote" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledByUserId" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "duty_sign_offs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "duty_sign_offs_leaveRequestId_key" ON "hr"."duty_sign_offs"("leaveRequestId");
CREATE UNIQUE INDEX "duty_sign_offs_contractId_key" ON "hr"."duty_sign_offs"("contractId");
CREATE UNIQUE INDEX "duty_sign_offs_organizationId_reference_key" ON "hr"."duty_sign_offs"("organizationId", "reference");
CREATE INDEX "duty_sign_offs_organizationId_status_expectedOn_idx" ON "hr"."duty_sign_offs"("organizationId", "status", "expectedOn");
CREATE INDEX "duty_sign_offs_employeeId_expectedOn_idx" ON "hr"."duty_sign_offs"("employeeId", "expectedOn");
CREATE INDEX "duty_sign_offs_supervisorUserId_status_idx" ON "hr"."duty_sign_offs"("supervisorUserId", "status");
ALTER TABLE "hr"."duty_sign_offs" ADD CONSTRAINT "duty_sign_offs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."duty_sign_offs" ADD CONSTRAINT "duty_sign_offs_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."duty_sign_offs" ADD CONSTRAINT "duty_sign_offs_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "hr"."leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."duty_sign_offs" ADD CONSTRAINT "duty_sign_offs_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "hr"."employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: the words are ones the app knows, and a form is about exactly one thing.
ALTER TABLE "hr"."duty_sign_offs" ADD CONSTRAINT "duty_sign_offs_check" CHECK (
  "status" IN ('AWAITING_EMPLOYEE', 'AWAITING_SUPERVISOR', 'AWAITING_HR', 'COMPLETED', 'CANCELLED')
  AND (("kind" = 'LEAVE' AND "leaveRequestId" IS NOT NULL AND "contractId" IS NULL)
    OR ("kind" = 'CONTRACT' AND "contractId" IS NOT NULL AND "leaveRequestId" IS NULL))
);
