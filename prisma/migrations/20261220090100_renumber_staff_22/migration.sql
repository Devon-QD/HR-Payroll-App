-- One-off renumbering (v0.49.0), approved by the owner on 4 Dec 2026.
--
-- Staff and Board members shared one EMPLOYEE counter. Staff used 11-21 and
-- the Board used 22-29 (BRD-0022 to BRD-0029), so the next staff member,
-- Kimba Anderson, was given 30 instead of 22. The Board now has its own
-- BOARD_MEMBER sequence (previous migration). This step:
--   1. renumbers Kimba Anderson 30 -> 22, and
--   2. sets the staff (EMPLOYEE) counter to 22, so the next staff member
--      gets 23. This holds whatever the counter was before (production's was
--      changed by hand from 30 to 21 at 13:43 on 4 Dec; left at 21 it would
--      hand out 22 again and collide with her).
--
-- It changes nothing unless ALL of these still hold:
--   - employee cmx90b3sm000801kn3k01buei is staff number 30, not deleted,
--     and is still named Kimba Anderson (names are anonymised in a staging
--     copy, so the name test is skipped only in a database named *staging*);
--   - she is the only staff member numbered above 21;
--   - nobody in the organisation is numbered 22;
--   - she has never been on a pay run (no pay line, payslip, payment or ACH
--     row numbered 30; payslips and ACH rows are the only places that copy
--     the number), so no stored document keeps 30.
-- Audit entries are written first. Safe to run again: once she is 22 the
-- guard no longer matches and nothing changes.

DO $$
DECLARE
  target_id   CONSTANT text := 'cmx90b3sm000801kn3k01buei';
  target      record;
  staff_seq   record;
BEGIN
  SELECT e."id", e."organizationId", e."employeeNumber", e."firstName", e."lastName"
    INTO target
  FROM "hr"."employees" e
  WHERE e."id" = target_id
    AND e."employeeNumber" = '30'
    AND e."workforceCategory" <> 'BOARD'
    AND e."deletedAt" IS NULL
    AND (
      (e."firstName" = 'Kimba' AND e."lastName" = 'Anderson')
      OR current_database() LIKE '%staging%'
    );

  IF target."id" IS NULL THEN
    RAISE NOTICE 'renumber_staff_22: employee 30 is not the expected record; nothing changed.';
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM "hr"."employees" e
    WHERE e."organizationId" = target."organizationId"
      AND e."id" <> target."id"
      AND e."employeeNumber" ~ '^[0-9]+$'
      AND e."employeeNumber"::bigint > 21
  ) THEN
    RAISE NOTICE 'renumber_staff_22: another staff member is numbered above 21; nothing changed.';
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM "hr"."employees" e
    WHERE e."organizationId" = target."organizationId"
      AND e."employeeNumber" ~ '^0*22$'
  ) THEN
    RAISE NOTICE 'renumber_staff_22: number 22 is already used; nothing changed.';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM "payroll"."payroll_line_items" WHERE "employeeId" = target."id")
     OR EXISTS (SELECT 1 FROM "payroll"."payslips" WHERE "employeeId" = target."id")
     OR EXISTS (SELECT 1 FROM "payroll"."payroll_payments" WHERE "employeeId" = target."id")
     -- ACH detail rows keep only the number (no employee id).
     OR EXISTS (SELECT 1 FROM "payroll"."ach_payment_batch_details" WHERE "employeeNumber" = '30') THEN
    RAISE NOTICE 'renumber_staff_22: employee 30 has pay history; nothing changed.';
    RETURN;
  END IF;

  SELECT s."id", s."currentNumber", s."version"
    INTO staff_seq
  FROM "core"."numbering_sequences" s
  WHERE s."organizationId" = target."organizationId" AND s."sequenceCode" = 'EMPLOYEE';

  -- 1. Audit entries first, while the old values can still be read.
  INSERT INTO "audit"."audit_events" ("id", "userId", "organizationId", "moduleKey", "action", "entityType", "entityId", "description", "oldValues", "newValues", "createdAt")
  VALUES (
    'audit_' || substr(md5('renumber-staff-22:employee:' || target."id"), 1, 24),
    NULL,
    target."organizationId",
    'hr',
    'UPDATE',
    'Employee',
    target."id",
    'Renumbering (v0.49.0, approved by the owner 4 Dec 2026): staff number 30 changed to 22. Board members now have their own numbering, so staff numbers continue from 21.',
    jsonb_build_object('employeeNumber', '30'),
    jsonb_build_object('employeeNumber', '22'),
    CURRENT_TIMESTAMP
  )
  ON CONFLICT ("id") DO NOTHING;

  IF staff_seq."id" IS NOT NULL AND staff_seq."currentNumber" <> 22 THEN
    INSERT INTO "audit"."audit_events" ("id", "userId", "organizationId", "moduleKey", "action", "entityType", "entityId", "description", "oldValues", "newValues", "createdAt")
    VALUES (
      'audit_' || substr(md5('renumber-staff-22:sequence:' || staff_seq."id"), 1, 24),
      NULL,
      target."organizationId",
      'admin',
      'UPDATE',
      'NumberingSequence',
      staff_seq."id",
      'Renumbering (v0.49.0, approved by the owner 4 Dec 2026): staff (EMPLOYEE) counter set to 22, so the next staff member gets 23. Board members use the new BOARD_MEMBER sequence.',
      jsonb_build_object('currentNumber', staff_seq."currentNumber"::text),
      jsonb_build_object('currentNumber', '22'),
      CURRENT_TIMESTAMP
    )
    ON CONFLICT ("id") DO NOTHING;
  END IF;

  -- 2. The renumbering itself.
  UPDATE "hr"."employees"
  SET "employeeNumber" = '22', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "id" = target."id" AND "employeeNumber" = '30';

  IF staff_seq."id" IS NOT NULL AND staff_seq."currentNumber" <> 22 THEN
    UPDATE "core"."numbering_sequences"
    SET "currentNumber" = 22, "version" = "version" + 1, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = staff_seq."id" AND "currentNumber" = staff_seq."currentNumber";
  END IF;

  RAISE NOTICE 'renumber_staff_22: employee % renumbered 30 -> 22; staff counter now 22.', target."id";
END $$;
