-- How a kind of stock is given out: SELF_SERVE (staff just take it) or
-- RECORDED. Null: same as its parent, or as it works today.
-- Additive: every existing category starts empty, so nothing changes.
ALTER TABLE "inventory"."categories" ADD COLUMN "issueStyle" TEXT;
ALTER TABLE "inventory"."categories" ADD CONSTRAINT "categories_issue_style"
  CHECK ("issueStyle" IS NULL OR "issueStyle" IN ('SELF_SERVE','RECORDED'));

-- A count may now say that staff used what is missing. The list only grows,
-- so every stored reason still fits.
ALTER TABLE "inventory"."stocktake_lines" DROP CONSTRAINT "stocktake_lines_reason";
ALTER TABLE "inventory"."stocktake_lines" ADD CONSTRAINT "stocktake_lines_reason"
  CHECK ("reason" IS NULL OR "reason" IN ('MISCOUNT','DAMAGED','LOST','UNRECORDED_ISSUE','UNRECORDED_RECEIPT','USED','OTHER'));
