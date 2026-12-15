-- Pay engine step 5a: how a contract is paid. Additive; every existing
-- contract stays SALARIED, so nothing about current pay changes.
CREATE TYPE "hr"."PayBasis" AS ENUM ('SALARIED', 'DAILY', 'HOURLY');

ALTER TABLE "hr"."employment_contracts"
  ADD COLUMN "payBasis" "hr"."PayBasis" NOT NULL DEFAULT 'SALARIED',
  ADD COLUMN "standardHoursPerDay" DECIMAL(4,2);
