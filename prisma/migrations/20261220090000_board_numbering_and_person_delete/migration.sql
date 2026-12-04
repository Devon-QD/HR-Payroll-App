-- v0.51.0, additive only. No existing row is changed.
--
-- 1. Deleting a person added in error (soft delete): three new nullable
--    columns on hr.employees. Existing people get NULL (not deleted).
ALTER TABLE "hr"."employees" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "hr"."employees" ADD COLUMN "deletedByUserId" TEXT;
ALTER TABLE "hr"."employees" ADD COLUMN "deleteReason" TEXT;

-- 2. Board members get their own numbering sequence (owner decision,
--    4 Dec 2026). Until now they shared the EMPLOYEE counter, shown as
--    BRD-00NN, so staff numbers skipped the numbers the Board used.
--    One BOARD_MEMBER row per organisation, continuing after the highest
--    BRD number already given out (BRD-0029 in production, so the next
--    Board member gets BRD-0030). An organisation that already has a
--    BOARD_MEMBER sequence keeps it unchanged.
INSERT INTO "core"."numbering_sequences"
  ("id", "organizationId", "sequenceCode", "prefix", "suffix", "currentNumber", "minimumLength", "resetFrequency", "isActive", "version", "createdAt", "updatedAt")
SELECT
  'seq_board_' || substr(md5('board-member-sequence:' || o."id"), 1, 20),
  o."id",
  'BOARD_MEMBER',
  'BRD-',
  NULL,
  COALESCE((
    SELECT max(substring(e."employeeNumber" FROM '^BRD-([0-9]+)$')::bigint)
    FROM "hr"."employees" e
    WHERE e."organizationId" = o."id" AND e."employeeNumber" ~ '^BRD-[0-9]+$'
  ), 0),
  4,
  'NEVER',
  true,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "core"."organizations" o
ON CONFLICT ("organizationId", "sequenceCode") DO NOTHING;
