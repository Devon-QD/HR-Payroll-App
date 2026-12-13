-- Changes asked for after leave was approved. New table only.
CREATE TABLE "hr"."leave_change_requests" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leaveRequestId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "newStartDate" TIMESTAMP(3),
    "newEndDate" TIMESTAMP(3),
    "newQuantity" DECIMAL(9,2),
    "plan" JSONB,
    "before" JSONB NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "leave_change_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "leave_change_requests_leaveRequestId_status_idx" ON "hr"."leave_change_requests"("leaveRequestId", "status");
CREATE INDEX "leave_change_requests_organizationId_status_idx" ON "hr"."leave_change_requests"("organizationId", "status");
ALTER TABLE "hr"."leave_change_requests" ADD CONSTRAINT "leave_change_requests_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "hr"."leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: one open change per request, and dates only with DATES.
CREATE UNIQUE INDEX "leave_change_requests_one_open_key" ON "hr"."leave_change_requests"("leaveRequestId") WHERE "status" = 'PENDING';
ALTER TABLE "hr"."leave_change_requests" ADD CONSTRAINT "leave_change_requests_kind_check" CHECK (
  ("kind" = 'DATES' AND num_nonnulls("newStartDate", "newEndDate", "newQuantity", "plan") = 4 AND "newEndDate" >= "newStartDate")
  OR ("kind" IN ('CANCEL', 'RETURN') AND num_nonnulls("newStartDate", "newEndDate", "newQuantity") = 0)
);
