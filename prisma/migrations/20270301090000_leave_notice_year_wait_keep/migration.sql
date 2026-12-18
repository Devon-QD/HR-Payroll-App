-- Leave asked for at short notice: the reason HR uses to process it.
-- Additive only: existing requests keep null (enough notice).
ALTER TABLE "hr"."leave_requests" ADD COLUMN IF NOT EXISTS "shortNoticeReason" TEXT;
ALTER TABLE "hr"."leave_requests" ADD COLUMN IF NOT EXISTS "shortNoticeDaysGiven" INTEGER;

-- Waiting period counted from the start of each contract year (off for
-- every existing leave type: nothing changes until HR switches it on).
ALTER TABLE "hr"."leave_types" ADD COLUMN IF NOT EXISTS "waitCountsEachYear" BOOLEAN NOT NULL DEFAULT false;

-- Approved carry-over: days kept at contract end on outside approval.
ALTER TYPE "hr"."LeaveOverrideKind" ADD VALUE IF NOT EXISTS 'KEEP_AT_CONTRACT_END';
