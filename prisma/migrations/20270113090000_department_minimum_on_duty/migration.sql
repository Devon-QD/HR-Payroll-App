-- Who's Out team cover (owner request, 10 Dec 2026): how many people a
-- department needs at work on a working day. Additive and idempotent: one
-- nullable column; no existing rows are changed.
ALTER TABLE "hr"."departments" ADD COLUMN IF NOT EXISTS "minimumOnDuty" INTEGER;
