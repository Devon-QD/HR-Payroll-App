-- A signing authority may also be held by one acting appointment
-- (hr.employee_job_changes.id). It is live only while the appointment is, so
-- its dates are never stored twice. No row is read or changed here.
--
-- To go back: run this again without 'ACTING'. NOT VALID keeps any rows given
-- meanwhile, and the older application ignores them.
ALTER TABLE "core"."signing_authorities" DROP CONSTRAINT IF EXISTS "signing_authorities_holderType_check";
ALTER TABLE "core"."signing_authorities"
  ADD CONSTRAINT "signing_authorities_holderType_check"
  CHECK ("holderType" IN ('POSITION', 'USER', 'GROUP', 'ACTING')) NOT VALID;
