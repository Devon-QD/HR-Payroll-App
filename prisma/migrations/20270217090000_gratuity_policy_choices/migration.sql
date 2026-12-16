-- Gratuity policy choices (Pay engine batch 4). Additive: defaults keep
-- today's behaviour (base salary only, a part month counts as a whole month).
ALTER TABLE "payroll"."gratuity_policies"
  ADD COLUMN "includeAllowances" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "partMonthBasis" TEXT NOT NULL DEFAULT 'WHOLE_MONTH';
