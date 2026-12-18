-- Each person's own choice of which Home alerts take turns (additive: one
-- nullable column; null = the organisation's earlier choice, else everything).
ALTER TABLE "core"."user_home_layouts" ADD COLUMN "alertRotation" JSONB;
