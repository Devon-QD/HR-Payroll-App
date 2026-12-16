-- Pay out unused leave when a contract ends (Pay engine batch 5). Additive:
-- the default keeps today's behaviour (unused leave is lost, not paid).
ALTER TABLE "hr"."leave_types"
  ADD COLUMN "payOutAtContractEnd" BOOLEAN NOT NULL DEFAULT false;
