-- ACKNOWLEDGE pipelines terminate as RECEIVED (e.g. sick leave recorded).
ALTER TYPE "hr"."LeaveRequestStatus" ADD VALUE IF NOT EXISTS 'RECEIVED' AFTER 'APPROVED';

ALTER TABLE "hr"."leave_requests"
ADD COLUMN IF NOT EXISTS "receivedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "pipelineSnapshot" JSONB;

-- CAPABILITY pool ack steps have no single position.
ALTER TABLE "hr"."leave_request_acknowledgements"
ALTER COLUMN "positionId" DROP NOT NULL;
