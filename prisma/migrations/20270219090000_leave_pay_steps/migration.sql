-- Pay while on leave, per leave type: null pays in full (as before).
ALTER TABLE "hr"."leave_types" ADD COLUMN "paySteps" JSONB;
