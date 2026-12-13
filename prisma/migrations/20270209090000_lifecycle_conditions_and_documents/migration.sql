-- Who a template task is for, and documents issued from a person's record.
-- Adds one empty column and one empty table. No existing row is changed.
ALTER TABLE "hr"."employee_lifecycle_template_tasks" ADD COLUMN "onlyWhen" JSONB;

CREATE TABLE "hr"."lifecycle_documents" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "issuedByUserId" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledByUserId" TEXT,
    "cancelReason" TEXT,
    CONSTRAINT "lifecycle_documents_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "lifecycle_documents_organizationId_reference_key" ON "hr"."lifecycle_documents"("organizationId", "reference");
CREATE INDEX "lifecycle_documents_employeeId_issuedAt_idx" ON "hr"."lifecycle_documents"("employeeId", "issuedAt");
ALTER TABLE "hr"."lifecycle_documents" ADD CONSTRAINT "lifecycle_documents_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."lifecycle_documents" ADD CONSTRAINT "lifecycle_documents_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
